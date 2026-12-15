// ============================================================================
// rd_parser —— 统一递归下降 + 表驱动 Pratt 解析器骨架（C1.3）
//
// 骨架纪律（计划 §3.2）：
//   - 表达式层纯 Pratt 查注册表 nud/led，优先级数据源自 §1.5 生成表；
//   - 声明/语句层按首 token 查注册表分发，骨架无任何 `if (kw === "match")`
//     式特性硬编码；仅有的回退是文法通用构造：表达式语句/赋值语句（语句
//     位置无关键字前缀的兜底）与蓝图断言 `expr => ...`（模块位置兜底）；
//   - 基质（跨特性共享、不构成"特性"的文法子程序）在骨架内：类型表达式、
//     模式、参数列表、FnHeader、Block。新增"特性"不需要改这些；
//   - 跳过 C1.2 已固化的冗余 ASI semi（契约行尾、块前、声明/语句边界）；
//   - 单条错误后恢复到下一声明/语句边界（synchronize），收集多诊断。
// ============================================================================

import { decodeJennyStringLit } from "../core/string_lit.ts";
import { makeSpan, mergeSpans, type SourceSpan } from "./span.ts";
import type { Token } from "./lexer.ts";
import type {
  Attribute,
  Block,
  CallArg,
  ConstructHead,
  ContractClause,
  ErrorSpec,
  Expr,
  FieldInit,
  FieldPattern,
  InitList,
  LValue,
  ModuleFile,
  Param,
  Pattern,
  ReturnSpec,
  Stmt,
  TopDecl,
  TypeExpr,
  TypeName,
  TypeParam,
  TypeRef,
  RefCtorName,
  VariadicParam,
  Visibility,
} from "./surface_ast.ts";
import {
  NUD_IDENT,
  NUD_INTERP,
  NUD_LITERAL,
  tableBp,
  type DeclParseHandler,
  type LedSpec,
  type NudHandler,
  type StmtParseHandler,
  type SyntaxFeature,
} from "../syntax/feature.ts";
import { features } from "../syntax/index.gen.ts";
import { E0101, E0102, E0103, E0110, E0112, E0223, FIX_E0101, FIX_E0102, FIX_E0103, FIX_E0105_NULLABLE_HEAD, FIX_E0110, FIX_E0112, FIX_E0223, W0304, parseErrorCode } from "./forbid.ts";
import { printType } from "./ast_printer.ts";
import { ATTRIBUTES } from "../attributes/registry.gen.ts";

// ---------------------------------------------------------------------------
// 注册表聚合
// ---------------------------------------------------------------------------

export interface Registry {
  readonly nud: ReadonlyMap<string, NudHandler>;
  readonly led: ReadonlyMap<string, LedSpec>;
  readonly decl: ReadonlyMap<string, DeclParseHandler>;
  readonly stmt: ReadonlyMap<string, StmtParseHandler>;
}

export function buildRegistry(feats: readonly SyntaxFeature[]): Registry {
  const nud = new Map<string, NudHandler>();
  const led = new Map<string, LedSpec>();
  const decl = new Map<string, DeclParseHandler>();
  const stmt = new Map<string, StmtParseHandler>();
  const dup = (kind: string, key: string, feat: string): never => {
    throw new Error(`注册表冲突：${kind}["${key}"] 被特性 ${feat} 重复注册`);
  };
  for (const f of feats) {
    for (const [k, h] of Object.entries(f.prattHooks?.nud ?? {})) {
      if (nud.has(k)) dup("nud", k, f.name);
      nud.set(k, h);
    }
    for (const [k, h] of Object.entries(f.prattHooks?.led ?? {})) {
      if (led.has(k)) dup("led", k, f.name);
      led.set(k, h);
    }
    for (const [k, h] of Object.entries(f.declParser ?? {})) {
      if (decl.has(k)) dup("declParser", k, f.name);
      decl.set(k, h);
    }
    for (const [k, h] of Object.entries(f.stmtParser ?? {})) {
      if (stmt.has(k)) dup("stmtParser", k, f.name);
      stmt.set(k, h);
    }
  }
  return { nud, led, decl, stmt };
}

// ---------------------------------------------------------------------------
// 诊断与错误恢复
// ---------------------------------------------------------------------------

export interface ParseDiagnostic {
  readonly message: string;
  readonly span: SourceSpan;
  readonly code?: string;
  readonly fixRecipe?: string;
}

export interface ParseResult {
  readonly file: ModuleFile;
  readonly diagnostics: readonly ParseDiagnostic[];
}

/** 内部控制流异常：诊断已入列，抛至语句/声明边界恢复 */
class ParseError extends Error {}

const ASSIGN_OPS = new Set(["=", "+=", "-=", "*=", "/=", "%=", "<<=", ">>=", "&=", "^=", "|="]);

/** 存储/引用构造器（类型上下文关键字，next/00 §1.2 上下文关键字段落） */
export const REF_CTORS: ReadonlySet<string> = new Set(["heap", "gc", "raw", "arena", "handle", "borrow", "shared"]);
const SHARED_MODES: ReadonlySet<string> = new Set(["readonly", "mutex", "rwlock", "atomic"]);

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export class Parser {
  private pos = 0;
  readonly diagnostics: ParseDiagnostic[] = [];
  /** 条件位置（if/while/guard/match  scrutinnee/for-iter）抑制 `T {` 被吃成
   *  构造表达式——EBNF 在该位置的固有歧义，按惯例保守消歧（见 C1.3 报告；S4 起
   *  覆盖全部构造形态，附录 B.2 第 7 条） */
  suppressStructInit = false;
  /** guard 条件位：`is T {…}` 无条件采纳字段模式（`else` 已显式分隔分支块，S1-1） */
  guardCond = false;
  /** 循环标号栈（内层在尾）。break/continue 的标号必须匹配其中一层（E0105） */
  readonly loopLabels: (string | null)[] = [];

  private readonly tokens: Token[]; // 可变副本：类型上下文拆分 `>>`
  private readonly registry: Registry;
  private readonly file: string;
  readonly allowBuiltinAttr: boolean;

  constructor(tokens: readonly Token[], registry: Registry, file: string, allowBuiltinAttr = false) {
    this.tokens = [...tokens];
    this.registry = registry;
    this.file = file;
    this.allowBuiltinAttr = allowBuiltinAttr;
  }

  // ---------------- 基础 ----------------

  peek(offset = 0): Token {
    const i = Math.max(0, Math.min(this.pos + offset, this.tokens.length - 1));
    return this.tokens[i];
  }
  next(): Token {
    const t = this.peek();
    if (t.kind !== "eof") this.pos += 1;
    return t;
  }
  atEof(): boolean {
    return this.peek().kind === "eof";
  }
  at(value: string): boolean {
    return this.peek().value === value;
  }
  atKind(kind: Token["kind"]): boolean {
    return this.peek().kind === kind;
  }
  atAny(values: readonly string[]): boolean {
    return values.includes(this.peek().value);
  }
  skipSemis(): void {
    while (this.peek().kind === "semi") this.next();
  }
  /** `>>` 拆分撤销日志（试解析回落时还原记号流，next/00 §1.5.1：试解析不改变记号流） */
  private shrSplits: { pos: number; orig: Token }[] = [];

  /** 回溯标记：记录 pos、诊断数与 `>>` 拆分数（试探性解析失败时回滚诊断与记号流） */
  mark(): { pos: number; diags: number; splits: number } {
    return { pos: this.pos, diags: this.diagnostics.length, splits: this.shrSplits.length };
  }
  reset(m: { pos: number; diags: number; splits: number }): void {
    this.pos = m.pos;
    this.diagnostics.length = m.diags;
    while (this.shrSplits.length > m.splits) {
      const s = this.shrSplits.pop()!;
      this.tokens.splice(s.pos, 2, s.orig);
    }
  }
  error(message: string, span: SourceSpan): never {
    this.diagnostics.push({ message, span });
    throw new ParseError(message);
  }
  /** 记下一条 E0105 解析错误并继续解析（旧写法迁移提示等可局部恢复的情形，避免连锁报错）。 */
  noteParseError(message: string, fixRecipe: string, span: SourceSpan): void {
    this.diagnostics.push({ code: parseErrorCode(this.file), message, fixRecipe, span });
  }
  /**
   * P-27 NS-4：由后缀产生式 `TypeExpr = BaseType "?"` 直接产出的类型节点（解析期集合，不往语法树加标记）。
   * 分组 `(T?)` 返回的是新节点、前缀可空（`[]? T`、`heap? T`）不经后缀分支，天然不在集合里；试探回溯时诊断随 `reset` 一起撤回。
   */
  private readonly postfixNullable = new WeakSet<object>();
  /**
   * P-27 NS-4：切片 / 定长数组 / 数组构造头的直接元素由后缀 `?` 直接产出时报 W0304（含义不变，仍是元素可空）。
   * `head` 是 `[]` 或 `[N]`；`elem` 是已解析的元素；诊断落在元素类型上。
   */
  warnBareNullableElem(head: string, elem: TypeExpr, whole = false): void {
    if (!this.postfixNullable.has(elem)) return;
    const isRaw = head === "raw" || head === "raw(mut)";
    const isSlice = head === "[]" || head === "mut []";
    const what = isRaw ? "原生指针" : isSlice ? "切片" : "定长数组";
    const bare: TypeExpr =
      isRaw
        ? { kind: "TypeRef", ctor: "raw", params: head === "raw(mut)" ? ["mut"] : [], inner: elem, span: elem.span }
        : head === "mut []"
          ? { kind: "TypeSlice", mutable: true, elem, span: elem.span }
          : head === "[]"
            ? { kind: "TypeSlice", elem, span: elem.span }
            : { kind: "TypeArray", len: head.slice(1, -1), elem, span: elem.span };
    // `whole`：`[]? T?` / `raw? T?`——整体可空、元素/内层也可空，规范写法保留整体的 `?`（`[]? (T?)` / `raw? (T?)`）
    const canonical = printType(whole ? { kind: "TypeNullable", inner: bare, span: elem.span } : bare);
    const elemLabel = isRaw ? "内层目标" : "元素";
    this.note(
      W0304,
      whole
        ? `这里的 \`?\` 属于${elemLabel}：这是整体可空、${elemLabel}也可空的${what} \`${canonical}\``
        : `这里的 \`?\` 属于${elemLabel}：这是${elemLabel}可空的${what} \`${canonical}\`，不是可空的${what} \`${head}? T\``,
      `这个写法等价于 \`${canonical}\`，请明确写成 \`${canonical}\`，以免和 \`${head}? T\` 混淆；要可空的${what}写 \`${head}? T\`。`,
      elem.span,
    );
  }
  /** 记下一条禁用语法并继续解析。不抛，避免把 E0101–E0103 淹没在连锁 E0105 里。 */
  note(code: string, message: string, fixRecipe: string, span: SourceSpan): void {
    this.diagnostics.push({ code, message, fixRecipe, span });
  }
  expect(value: string, what?: string): Token {
    const t = this.peek();
    if (t.value !== value) {
      this.error(`期望 ${what ?? `\`${value}\``}，得到 ${describeToken(t)}`, t.span);
    }
    return this.next();
  }
  expectIdent(what = "标识符"): Token {
    const t = this.peek();
    if (t.kind !== "ident") this.error(`期望${what}，得到 ${describeToken(t)}`, t.span);
    return this.next();
  }
  /** 类型声明名 / 泛型形参名：域词在类型命名空间保留（命名统一提案 P1）。记诊断但不抛 */
  expectTypeDeclName(what: string): Token {
    const t = this.expectIdent(what);
    if (REF_CTORS.has(t.value)) {
      this.diagnostics.push({
        message: `\`${t.value}\` 是存储/引用构造器，在类型命名空间保留，不能用作${what}`,
        span: t.span,
      });
    }
    return t;
  }

  /** 表达式位置的普通标识符 nud（供 heap / gc 构造前缀消歧失败时回落） */
  parseIdentNud(tok: Token): Expr {
    return this.registry.nud.get(NUD_IDENT)!(this, tok);
  }

  /** 类型上下文的 `>>`：拆成两个 `>`（嵌套泛型闭合，如 Vec<Vec<i64>>）。
      记入撤销日志——`reset()` 回到标记前的拆分一并还原 */
  splitShr(): void {
    const t = this.peek();
    if (t.value !== ">>") return;
    const first: Token = { ...t, value: ">", span: { ...t.span, endCol: t.span.startCol } };
    const second: Token = { ...t, value: ">", newlineBefore: false, span: { ...t.span, startCol: t.span.startCol + 1 } };
    this.shrSplits.push({ pos: this.pos, orig: t });
    this.tokens.splice(this.pos, 1, first, second);
  }

  /** 当前 token 是否可充当类型路径段（ident 或 void/never 标量关键字） */
  private atTypeNameStart(): boolean {
    const t = this.peek();
    return t.kind === "ident" || t.value === "void" || t.value === "never";
  }

  // ---------------- 错误恢复 ----------------

  /** 跳到下一语句/声明边界：semi（消费）或 `}`（留待上层消费）或 eof */
  synchronize(): void {
    while (!this.atEof()) {
      const t = this.peek();
      if (t.kind === "semi") {
        this.next();
        return;
      }
      if (t.value === "}") return;
      this.next();
    }
  }

  // ---------------- 顶层：ModuleFile ----------------

  parseModuleFile(): ModuleFile {
    const start = this.peek().span;
    let moduleDecl: TopDecl | null = null;
    const items: TopDecl[] = [];
    while (!this.atEof()) {
      this.skipSemis();
      if (this.atEof()) break;
      try {
        const tok = this.peek();
        const handler = this.registry.decl.get(tok.value);
        let decl: TopDecl;
        if (handler) {
          decl = handler(this, null);
        } else if (tok.kind === "ident" && tok.value === "let") {
          // 顶层 `let` 不是声明。吃掉整句，只留 E0102。
          this.parseLetStmt();
          continue;
        } else {
          // 模块位置兜底：蓝图断言 `expr => ...`（BlueprintTest 第一备选）
          const expr = this.parseExpr(0);
          if (this.at("=>")) {
            this.next();
            decl = this.parseBlueprintAssertTail(expr);
          } else {
            this.error(
              `期望顶层声明（module/import/struct/enum/error/trait/impl/fn/test 等），得到表达式 \`${firstTokenText(expr)}\``,
              expr.span,
            );
          }
        }
        if (decl.kind === "ModuleDecl") {
          if (moduleDecl !== null || items.length > 0) {
            this.diagnostics.push({ message: "module 声明必须是文件首个声明", span: decl.span });
          } else {
            moduleDecl = decl;
            continue;
          }
        }
        items.push(decl);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        const before = this.pos;
        this.synchronize();
        if (this.pos === before && !this.atEof()) this.next(); // 无进展时强制前进，防死循环
      }
    }
    const end = this.peek().span;
    return {
      kind: "ModuleFile",
      module: moduleDecl as ModuleFile["module"],
      items,
      span: mergeSpans(start, end),
    };
  }

  /** 注册表再分发（pub/pkg 可见性前缀后的二次分发；骨架通用机制） */
  dispatchDecl(vis: Visibility | null): TopDecl {
    const tok = this.peek();
    const handler = this.registry.decl.get(tok.value);
    if (!handler) {
      this.error(`可见性修饰后期望声明关键字，得到 ${describeToken(tok)}`, tok.span);
    }
    return handler(this, vis);
  }

  /** TopDeclBlock = "{" { ImportDecl | TopLevelDecl } "}"（用于顶层 @spin if 分支，R19 §2 / R14 附录 A） */
  parseTopDeclBlock(): { items: TopDecl[]; span: SourceSpan } {
    const open = this.expect("{");
    const items: TopDecl[] = [];
    for (;;) {
      this.skipSemis();
      if (this.at("}") || this.atEof()) break;
      try {
        const tok = this.peek();
        const handler = this.registry.decl.get(tok.value);
        if (!handler) {
          this.error(`顶层 \`@spin if\` 块内只允许顶层声明或 \`import\`，得到 ${describeToken(tok)}`, tok.span);
        }
        const decl = handler(this, null);
        if (decl.kind === "ModuleDecl") {
          this.noteParseError("`module` 声明不能写在 `@spin if` 块内（必须是文件首个声明）", "将 `module` 声明移至文件顶部。", decl.span);
          continue;
        }
        if (decl.kind === "BlueprintTestBlock" || decl.kind === "BlueprintAssert") {
          this.noteParseError("顶层 `@spin if` 块内不允许写蓝图测试或断言", "将测试或断言移到 `@spin if` 之外。", decl.span);
          continue;
        }
        items.push(decl);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        const before = this.pos;
        this.synchronize();
        if (this.pos === before && !this.at("}") && !this.atEof()) this.next();
      }
    }
    const close = this.expect("}");
    return { items, span: mergeSpans(open.span, close.span) };
  }

  private parseBlueprintAssertTail(expr: Expr): TopDecl {
    // 已消费 `=>`；尾部：`err ( TypePath )` 或 Expr
    if (this.at("err") && this.peek(1).value === "(") {
      this.next(); // err
      this.next(); // (
      const errorType = this.parseTypeName();
      this.expect(")");
      return {
        kind: "BlueprintAssert",
        expr,
        expected: null,
        errorType,
        span: mergeSpans(expr.span, this.peek(-1).span),
      };
    }
    const expected = this.parseExpr(0);
    return {
      kind: "BlueprintAssert",
      expr,
      expected,
      errorType: null,
      span: mergeSpans(expr.span, expected.span),
    };
  }

  // ---------------- 语句 ----------------

  /**
   * `let` / `let mut` 绑定。调用方已确认当前 token 是标识符 let。
   * 按 val 恢复，模式与初值照常解析。
   */
  parseLetStmt(): Stmt {
    const tok = this.peek();
    this.note(E0102, "禁用 let 绑定。", FIX_E0102, tok.span);
    this.next();
    if (this.at("mut")) this.next();
    const pattern = this.parsePattern();
    let typeAnn = null;
    if (this.at(":")) {
      this.next();
      typeAnn = this.parseTypeExpr();
    }
    this.expect("=", "`let` 绑定必须初始化（`=`）");
    const value = this.parseExpr(0);
    return { kind: "ValStmt", pattern, typeAnn, value, span: mergeSpans(tok.span, value.span) };
  }

  /**
   * `if let` 的后半。当前 token 不是 let 时返回 null。
   * 吃掉模式和 `=`，返回右侧表达式充当 if 条件，好让块继续解析。
   */
  consumeIfLet(): Expr | null {
    const tok = this.peek();
    if (!(tok.kind === "ident" && tok.value === "let")) return null;
    this.note(E0102, "禁用 if let。", FIX_E0102, tok.span);
    this.next();
    if (this.at("mut")) this.next();
    this.parsePattern();
    this.expect("=");
    return this.parseCondExpr();
  }

  parseStmt(): Stmt {
    this.skipSemis();
    const tok = this.peek();
    if (tok.kind === "ident" && tok.value === "let") return this.parseLetStmt();
    const handler = this.registry.stmt.get(tok.value);
    if (handler) return handler(this);
    return this.parseExprOrAssignStmt();
  }

  /** 骨架回退：表达式语句 / 赋值语句（无关键字前缀的文法通用构造；上下文关键字语句不成立时也回落到这里） */
  parseExprOrAssignStmt(): Stmt {
    const expr = this.parseExpr(0);
    if (ASSIGN_OPS.has(this.peek().value)) {
      const opTok = this.next();
      const value = this.parseExpr(0);
      return {
        kind: "AssignStmt",
        target: this.exprToLValue(expr),
        op: opTok.value,
        value,
        span: mergeSpans(expr.span, value.span),
      };
    }
    return { kind: "ExprStmt", expr, span: expr.span };
  }

  private exprToLValue(expr: Expr): LValue {
    const path: LValue["path"][number][] = [];
    let cur: Expr = expr;
    for (;;) {
      if (cur.kind === "GroupExpr") {
        cur = cur.inner; // `(*p).f = v`：括号只分组
      } else if (cur.kind === "UnaryExpr" && cur.op === "*") {
        // P-28：前缀解引用，操作数是更靠近基部的路径
        path.unshift({ kind: "deref", span: cur.span });
        cur = cur.operand;
      } else if (cur.kind === "FieldExpr") {
        path.unshift({ kind: "field", name: cur.name, span: cur.span });
        cur = cur.target;
      } else if (cur.kind === "IndexExpr") {
        path.unshift({ kind: "index", index: cur.index, span: cur.span });
        cur = cur.target;
      } else if (
        cur.kind === "PropagateExpr" &&
        cur.inner.kind === "CallExpr" &&
        cur.inner.args.length === 0 &&
        cur.inner.callee.kind === "FieldExpr"
      ) {
        // PlaceCall：`a.get_mut()?.succ = rhs`（M-K8-02）。文法只认零实参方法调用 + `?`，白名单留给语义层
        path.unshift({ kind: "PlaceCall", name: cur.inner.callee.name, span: cur.span });
        cur = cur.inner.callee.target;
      } else if (
        cur.kind === "OptChainExpr" &&
        cur.target.kind === "CallExpr" &&
        cur.target.args.length === 0 &&
        cur.target.callee.kind === "FieldExpr"
      ) {
        // 词法把 `)?.succ` 读成可选链 `?.`；赋值目标中可选链没有意义，按“传播 `?` + 字段”解释
        path.unshift({ kind: "field", name: cur.name, span: cur.span });
        path.unshift({ kind: "PlaceCall", name: cur.target.callee.name, span: cur.target.span });
        cur = cur.target.callee.target;
      } else if (cur.kind === "IdentExpr" || cur.kind === "SelfExpr") {
        // self 基部：EBNF LValue = Ident 起（未含 self，规范缺口）；
        // 方法内 `self.x = v` 是自然形态，保守扩展基部允许 self（C1.4 报告）
        const base = cur.kind === "SelfExpr" ? "self" : cur.name;
        return { kind: "LValue", base, path, span: expr.span };
      } else {
        this.error("赋值目标必须是标识符 / self / 字段 / 下标 / 前缀 * 解引用链（LValue）", expr.span);
      }
    }
  }

  // ---------------- Block（§3.2 块尾值） ----------------

  parseBlock(): Block {
    const open = this.expect("{", "块起始 `{`");
    const stmts: Stmt[] = [];
    let tail: Expr | null = null;
    let prevStmt: { endLine: number; blockEnded: boolean } | null = null;
    for (;;) {
      let hadSep = false;
      while (this.peek().kind === "semi") {
        hadSep = true;
        this.next();
      }
      if (this.atEof()) this.error("未闭合的块（缺少 `}`）", open.span);
      if (this.at("}")) break;
      const startTok = this.peek();
      // D466（用户决策 Q1=B，R14 §1.4）：同一行非块结尾语句后无 `;` 直接接下一条语句严报 E0105；
      // 以 `}` 结尾的块语句（guard/for/while/mask/uncheck/rcheck 及顶层 if/match/@spin if）自终结可省 `;`；
      // 词法器未注入 ASI 的合法跨行（括号内多行闭包、换行接 mask）由 newlineBefore / 行号差识别放行。
      const missingSameLineSemi =
        prevStmt !== null &&
        !hadSep &&
        !prevStmt.blockEnded &&
        !startTok.newlineBefore &&
        startTok.span.startLine <= prevStmt.endLine;
      const diagBefore = this.diagnostics.length;
      let stmt: Stmt | null = null;
      try {
        stmt = this.parseStmt();
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        const before = this.pos;
        this.synchronize();
        if (this.pos === before && !this.atEof()) this.next(); // 无进展时强制前进，防死循环
        prevStmt = null;
        continue;
      }
      if (missingSameLineSemi) {
        // 仅当后续语句起始点本身未报解析错时补报缺 `;`（避免对 `{`/`)` 等非法残余记号在同一列级联重报两次 E0105）
        let alreadyErrAtStart = false;
        for (let di = diagBefore; di < this.diagnostics.length; di++) {
          const d = this.diagnostics[di]!;
          if (
            (d.code === undefined || d.code === null || d.code.startsWith("E0105")) &&
            d.span.startLine === startTok.span.startLine &&
            d.span.startCol === startTok.span.startCol
          ) {
            alreadyErrAtStart = true;
            break;
          }
        }
        if (!alreadyErrAtStart) {
          this.noteParseError(
            "同一行多条语句之间必须用 `;` 分隔（R14 §1.4）",
            "在两条语句之间插入 `;` 或换行分隔。",
            startTok.span,
          );
        }
      }
      // 尾值判定：ExprStmt 之后至多跟 ASI 注入 semi 即 `}`（显式 `;` 则贬为语句）
      if (stmt.kind === "ExprStmt") {
        const save = this.pos;
        let explicitSemi = false;
        while (this.peek().kind === "semi") {
          if (this.peek().asi === false) explicitSemi = true;
          this.next();
        }
        if (this.at("}") && !explicitSemi) {
          tail = stmt.expr;
          break;
        }
        this.pos = save;
      } else if (
        stmt.kind === "AnnotatedStmt" &&
        stmt.stmt.kind === "ExprStmt" &&
        stmt.stmt.expr.kind !== "IfExpr" &&
        stmt.stmt.expr.kind !== "MatchExpr"
      ) {
        // P-07 §3.4.3：块尾表达式不是语句，不能附着属性（报 E0112；if/match 已在 core_stmt 报过一次，此处不重复报）
        const save = this.pos;
        let explicitSemi = false;
        while (this.peek().kind === "semi") {
          if (this.peek().asi === false) explicitSemi = true;
          this.next();
        }
        if (this.at("}") && !explicitSemi) {
          this.note(E0112, `属性 \`@${stmt.attr.name}\` 不能附着在块尾表达式上（请先绑定到 val/var 语句再标注）。`, FIX_E0112, stmt.attr.span);
        }
        this.pos = save;
      }
      stmts.push(stmt);
      let hadStmtParseErr = false;
      for (let di = diagBefore; di < this.diagnostics.length; di++) {
        const c = this.diagnostics[di]!.code;
        if (c === undefined || c === null || c.startsWith("E0105")) {
          hadStmtParseErr = true;
          break;
        }
      }
      prevStmt = hadStmtParseErr || (stmt.kind === "ExprStmt" && stmt.expr.kind === "ErrorExpr")
        ? null
        : { endLine: stmt.span.endLine, blockEnded: isBlockEndedStmt(stmt) };
    }
    const close = this.expect("}");
    return { kind: "Block", stmts, tail, span: mergeSpans(open.span, close.span) };
  }

  // ---------------- 表达式（Pratt，纯注册表查表） ----------------

  parseExpr(minBp = 0): Expr {
    const tok = this.peek();
    let left: Expr;
    // 前缀 `&` / `&mut` 是禁用的取地址或引用，不是按位与。按位与仍走中缀 led。
    if (tok.value === "&") {
      this.note(E0101, "禁用 `&` 引用或取地址。", FIX_E0101, tok.span);
      this.next();
      if (this.at("mut")) this.next();
      left = this.parseExpr(130);
    } else if (tok.kind === "meta_ident") {
      this.next();
      left = { kind: "MetaIdentExpr", name: tok.value.slice(1), span: tok.span };
    } else {
      const key =
        tok.kind === "int" || tok.kind === "float" || tok.kind === "string" || tok.kind === "char"
          ? NUD_LITERAL
          : tok.kind === "interp_single" || tok.kind === "interp_start"
            ? NUD_INTERP
            : tok.kind === "ident"
              ? this.registry.nud.has(tok.value) ? tok.value : NUD_IDENT // heap / gc 构造前缀消歧（closures 特性）
              : tok.value;
      const nud = this.registry.nud.get(key);
      if (!nud) this.error(`期望表达式，得到 ${describeToken(tok)}`, tok.span);
      left = nud(this, tok);
    }
    for (;;) {
      const t = this.peek();
      // P-06 v2.2：插值字符串静态段记号（如 `f"{a}|{b}"` 里的 `interp_mid "|"`）绝不得参与中缀/后缀解析
      if (t.kind === "interp_single" || t.kind === "interp_start" || t.kind === "interp_mid" || t.kind === "interp_end") {
        break;
      }
      // 中缀 `x as T`。`.as<T>()` 的 token 是 `.`，不会进这里。
      if (this.at("as")) {
        const asTok = this.next();
        this.note(E0103, "禁用 `x as T` 转换。", FIX_E0103, asTok.span);
        const toType = this.parseTypeExpr();
        left = {
          kind: "CastExpr",
          target: left,
          toType,
          checked: false,
          span: mergeSpans(left.span, toType.span),
        };
        continue;
      }
      // `f<A, 3>(x)` 显式泛型调用（next/00 §1.5.1 消歧）：`<` 紧跟 IdentExpr/FieldExpr 时
      // 按后缀级优先级试解 `"<" TypeArgList ">"`——`>` 后是 `(` 即采纳、不回落（实参错误按调用报告），
      // 其余 reset 还原记号流与 `>>` 拆分、回到 `<` 中缀比较。挂在主循环而非 led，
      // 使 `p.m<T>(x)` 在 `+` 等中缀右操作数内也能采纳而不改变比较分组
      if (t.value === "<" && (left.kind === "IdentExpr" || left.kind === "FieldExpr")) {
        const mark = this.mark();
        let targs: TypeExpr[] | null = null;
        try {
          targs = this.parseTypeArgs();
        } catch {
          targs = null;
        }
        if (targs !== null && this.at("(")) {
          this.next();
          const args = this.parseCallArgs();
          const close = this.expect(")");
          left = {
            kind: "CallExpr", callee: left, args, typeArgs: targs,
            span: mergeSpans(left.span, close.span),
          } as Expr;
          continue;
        }
        this.reset(mark); // §1.5.1 第 2 条：定为比较，还原记号流
      }
      const led = this.registry.led.get(t.value);
      if (!led) break;
      const bp = led.bp ?? tableBp(t.value);
      if (bp === undefined || bp < minBp) break;
      left = led.fn(this, left, t, bp);
    }
    return left;
  }

  /** 条件位置表达式（抑制 StructInit 歧义；见 suppressStructInit 注释） */
  parseCondExpr(): Expr {
    const saved = this.suppressStructInit;
    this.suppressStructInit = true;
    try {
      return this.parseExpr(0);
    } finally {
      this.suppressStructInit = saved;
    }
  }

  /** guard 条件：同 parseCondExpr，另标记 guardCond（S1-1：`is T {…}` 无条件字段模式） */
  parseGuardCondExpr(): Expr {
    const saved = this.guardCond;
    this.guardCond = true;
    try {
      return this.parseCondExpr();
    } finally {
      this.guardCond = saved;
    }
  }

  /** 前瞻：当前位置到条件自然结束之间是否出现可作分支块的 `{`（括号内 `{` 是嵌套块，跳过） */
  private condEndsWithBlock(): boolean {
    const m = this.mark();
    try {
      let pd = 0;
      for (;;) {
        const t = this.next();
        if (t.kind === "eof") return false;
        const v = t.value;
        if (v === "(" || v === "[") { pd++; continue; }
        if (v === ")" || v === "]") { pd--; continue; }
        if (v === "{") {
          if (pd <= 0) return true;
          let bd = 1;
          while (bd > 0) {
            const u = this.next();
            if (u.kind === "eof") return false;
            if (u.value === "{") bd++;
            else if (u.value === "}") bd--;
          }
          continue;
        }
        if (t.kind === "semi") {
          if (t.asi) {
            let k = 0;
            while (this.peek(k).kind === "semi") k++;
            const nextNonSemi = this.peek(k);
            if (
              nextNonSemi.value === "{" ||
              nextNonSemi.value === "invariant" ||
              (nextNonSemi.kind === "ident" && nextNonSemi.value === "decreases")
            ) {
              continue;
            }
          }
          return false;
        }
        if (v === "}" || v === ";" || v === "else" || v === "->" || v === "=>") return false;
      }
    } finally {
      this.reset(m);
    }
  }

  // ---------------- 基质：类型表达式（A.4） ----------------

  parseTypeExpr(allowPipeAfter = false): TypeExpr {
    const base = this.parseBaseType();
    let out: TypeExpr = base;
    if (this.at("?")) {
      const q = this.next();
      out = { kind: "TypeNullable", inner: base, span: mergeSpans(base.span, q.span) };
      this.postfixNullable.add(out); // P-27：后缀产生式直接产出的节点
    }
    if (!allowPipeAfter && this.at("|")) {
      let endSpan = out.span;
      while (this.at("|")) {
        this.next();
        const rhs = this.parseBaseType();
        endSpan = rhs.span;
        if (this.at("?")) endSpan = this.next().span;
      }
      (out as { invalidUnionSpan?: SourceSpan }).invalidUnionSpan = mergeSpans(out.span, endSpan);
    }
    return out;
  }

  private parseBaseType(): TypeExpr {
    const tok = this.peek();
    // `&` / `&mut` 不是类型前缀。剥掉后按里面的类型继续，保留 E0101。
    if (tok.value === "&") {
      this.note(E0101, "禁用 `&` 引用类型。", FIX_E0101, tok.span);
      this.next();
      if (this.at("mut") && this.peek(1).value !== "dyn" && !(this.peek(1).value === "[" && this.peek(2).value === "]")) this.next();
      return this.parseBaseType();
    }
    // RefCtor ["?"] TypeExpr（命名统一提案）
    if (tok.kind === "ident" && REF_CTORS.has(tok.value)) return this.parseRefType();
    if (tok.value === "mut" && this.peek(1).value === "dyn") {
      this.next();
      return this.parseTypeDyn("mut", tok.span);
    }
    if (tok.value === "mut" && this.peek(1).value === "[" && this.peek(2).value === "]") {
      this.next(); // mut
      this.next(); // [
      this.next(); // ]
      const q = this.at("?") ? (this.next(), true) : false;
      const elem = this.parseTypeExpr(true);
      this.warnBareNullableElem("mut []", elem, q);
      const sl: TypeExpr = { kind: "TypeSlice", mutable: true, elem, span: mergeSpans(tok.span, elem.span) };
      return q ? { kind: "TypeNullable", inner: sl, span: sl.span } : sl;
    }
    if (tok.value === "dyn") return this.parseTypeDyn(null, tok.span);
    // 栈闭包接口类型 "fn" "(" [TypeList] ")" "->" ReturnSpec（heap fn / gc fn 经 RefCtor 包裹）
    if (tok.value === "fn") return this.parseTypeFn(tok.span);
    // "[" Expr "]" TypeExpr / "[" "]" TypeExpr
    if (tok.value === "[") {
      this.next();
      // P-27 NS-1 / NS-2：`[]? T` ≡ `([]T)?`、`[N]? T` ≡ `([N]T)?`——`?` 紧跟构造器，与 `heap? T` 同构（整体可空）
      const wrapQ = (t: TypeExpr, q: boolean): TypeExpr => (q ? { kind: "TypeNullable", inner: t, span: t.span } : t);
      if (this.at("]")) {
        this.next();
        const q = this.at("?") ? (this.next(), true) : false;
        // 台账 D213：前缀构造器的元素类型不吞 `|`，交由外层决定（约束位/别名右侧按并集收，值位由外层报 E0343）
        const elem = this.parseTypeExpr(true);
        this.warnBareNullableElem("[]", elem, q);
        return wrapQ({ kind: "TypeSlice", elem, span: mergeSpans(tok.span, elem.span) }, q);
      }
      const lenTok = this.peek();
      const lenExpr = this.parseExpr(0);
      this.expect("]");
      const q = this.at("?") ? (this.next(), true) : false;
      const elem = this.parseTypeExpr(true);
      const lenSrc = lenExpr.kind === "LiteralExpr" ? lenExpr.value : lenExpr.kind === "IdentExpr" ? lenExpr.name : lenTok.value;
      this.warnBareNullableElem(`[${lenSrc}]`, elem, q);
      if (lenExpr.kind === "LiteralExpr" && lenExpr.litKind === "int") {
        return wrapQ({ kind: "TypeArray", len: lenExpr.value, elem, span: mergeSpans(tok.span, elem.span) }, q);
      }
      const rawLen = lenExpr.kind === "IdentExpr" ? lenExpr.name : lenTok.value;
      return wrapQ({ kind: "TypeArray", len: rawLen, lenExpr, elem, span: mergeSpans(tok.span, elem.span) }, q);
    }
    // "(" TypeExpr "," TypeExpr {"," TypeExpr} ")" | "(" TypeExpr ")"；() 不是类型（P-29 FC-1）
    if (tok.value === "(") {
      this.next();
      const items: TypeExpr[] = [];
      this.skipSemis();
      if (this.at(")")) {
        const close = this.next();
        const sp = mergeSpans(tok.span, close.span);
        this.noteParseError("`()` 不是类型也不是表达式；无值写 `void`", "无返回值或空类型请改写 `void`；元组至少需要两项，如 `(i64, bool)`。", sp);
        return { kind: "TypeName", path: ["void"], segArgs: [[]], span: sp };
      }
      for (;;) {
        items.push(this.parseTypeExpr());
        if (!this.at(",")) break;
        this.next();
        this.skipSemis();
      }
      const close = this.expect(")");
      // core/01 匿名积类型条（N2.5）：单元素圆括号 `(T)` 是分组不是一元组（S2.1b-3：`([]u8)?` 须能写出可空切片）
      if (items.length === 1) return { ...items[0]!, span: mergeSpans(tok.span, close.span) };
      return { kind: "TypeTuple", items, span: mergeSpans(tok.span, close.span) };
    }
    // ScalarType / TypePath（含 Self 首段）
    if (this.atTypeNameStart() || tok.value === "Self") return this.parseTypeName();
    this.error(`期望类型表达式，得到 ${describeToken(tok)}`, tok.span);
  }

  /**
   * TypePath = PathHead {"." PathSeg}；PathHead = "Self" | PathSeg；PathSeg = Ident ["<" TypeArgList ">"]。
   * 每段可带泛型实参（S4，路径提案 §4）；`::` 报 E0110 后按 `.` 继续。
   */
  parseTypeName(): TypeName {
    const first = this.peek();
    if (!this.atTypeNameStart() && first.value !== "Self") this.error(`期望类型名，得到 ${describeToken(first)}`, first.span);
    const path: string[] = [];
    const segArgs: TypeExpr[][] = [];
    const seg = (name: string): void => {
      path.push(name);
      segArgs.push(this.at("<") ? this.parseTypeArgs() : []);
    };
    seg(this.next().value);
    for (;;) {
      if (this.at("::")) {
        this.note(E0110, "路径分隔符 `::` 已删除。", FIX_E0110, this.peek().span);
      } else if (!(this.at(".") && this.peek(1).kind === "ident")) {
        break;
      }
      this.next();
      seg(this.expectIdent("类型路径段").value);
    }
    return { kind: "TypeName", path, segArgs, span: mergeSpans(first.span, this.peek(-1).span) };
  }

  /** "<" TypeArg {"," TypeArg} ">"；TypeArg = TypeExpr ["!" ErrorSpec] | ConstArgExpr（P-35 已移除 Brand） */
  parseTypeArgs(): TypeExpr[] {
    const args: TypeExpr[] = [];
    this.expect("<");
    this.skipSemis();
    // P-35 错误恢复：如 `BumpArena<'a>` 词法层已报 E0105 并丢弃 `'a`，静默闭合避免级联解析报错
    if ((this.at(">") || this.at(">>")) && this.peek().afterRemovedBrand) {
      this.splitShr();
      this.next();
      return args;
    }
    for (;;) {
      if (this.at(",") && this.peek().afterRemovedBrand) {
        this.next();
        this.skipSemis();
        if (this.at(">") || this.at(">>")) break;
        continue;
      }
      if (this.isConstArgLiteralStart()) {
        const expr = this.parseConstLiteralArg();
        args.push({ kind: "TypeConstArg", expr, span: expr.span });
      } else if (this.at("(") && !this.looksLikeTupleTypeArg()) {
        const open = this.next();
        const expr = this.parseExpr(0);
        const close = this.expect(")");
        args.push({ kind: "TypeConstArg", expr, span: mergeSpans(open.span, close.span) });
      } else {
        const ok = this.parseTypeExpr();
        if (this.at("!")) {
          // TypeArg = TypeExpr ["!" ErrorSpec]：类型实参位置的错误联合（2026-10-25 1C G6）
          const error = this.parseErrorSpecAfterBang();
          args.push({ kind: "TypeResult", ok, error, span: mergeSpans(ok.span, error.span) });
        } else {
          args.push(ok);
        }
      }
      if (!this.at(",")) break;
      this.next();
      this.skipSemis();
      if ((this.at(">") || this.at(">>")) && this.peek().afterRemovedBrand) break;
    }
    this.splitShr();
    this.expect(">", "泛型实参列表闭合 `>`");
    return args;
  }

  private isConstArgLiteralStart(): boolean {
    const t = this.peek();
    if (t.kind === "int" || t.kind === "float" || t.kind === "string" || t.kind === "char") return true;
    if (t.value === "true" || t.value === "false") return true;
    if (t.value === "-" && (this.peek(1).kind === "int" || this.peek(1).kind === "float")) return true;
    return false;
  }

  /** 解析 `<...>` 内的单字面量常量实参（不吃 `>` 比较中缀，复合算术须加括号 `(2 + 2)`） */
  private parseConstLiteralArg(): Expr {
    if (this.at("-")) {
      const minus = this.next();
      const lit = this.parseConstLiteralArg();
      return { kind: "UnaryExpr", op: "-", operand: lit, span: mergeSpans(minus.span, lit.span) };
    }
    const t = this.next();
    const litKind = t.value === "true" || t.value === "false" ? "bool" : (t.kind as "int" | "float" | "string" | "char");
    return { kind: "LiteralExpr", litKind, value: t.value, span: t.span };
  }

  /** 试探 `(` 后是否为合法元组类型实参 `(T1, ...)`，否则按括号常量表达式 `(Expr)` 解析 */
  private looksLikeTupleTypeArg(): boolean {
    const m = this.mark();
    try {
      this.parseBaseType();
      return this.at(",") || this.at(">") || this.at(">>") || this.at("?") || this.at("!");
    } catch {
      return false;
    } finally {
      this.reset(m);
    }
  }

  private parseTypeFn(start: SourceSpan): TypeExpr {
    this.expect("fn");
    this.expect("(");
    const params: TypeExpr[] = [];
    const paramModes: ("mut" | "own" | null)[] = [];
    this.skipSemis();
    if (!this.at(")")) {
      for (;;) {
        // FnTypeParam = [ParamMode] TypeExpr（2026-10-25 1C G2；P-38 Q1 LL(3)）：`mut dyn` 与 `mut []` 是类型本身，不当模式；`mut [N]` 是 ParamMode mut + [N]T
        const isMutDyn = this.at("mut") && this.peek(1).value === "dyn";
        const isMutSlice = this.at("mut") && this.peek(1).value === "[" && this.peek(2).value === "]";
        const isMode = this.atAny(["mut", "own"]) && !isMutDyn && !isMutSlice;
        paramModes.push(isMode ? (this.next().value as "mut" | "own") : null);
        params.push(this.parseTypeExpr());
        if (!this.at(",")) break;
        this.next();
        this.skipSemis();
      }
    }
    this.expect(")");
    this.expect("->");
    const ret = this.parseReturnSpec(true);
    return { kind: "TypeFn", params, paramModes, ret, span: mergeSpans(start, ret.span) };
  }

  /**
   * RefCtor ["?"] TypeExpr。构造器参数表：gc(weak) / arena(mut) / handle(own) / borrow(mut) /
   * shared(Mode[, weak] | weak)。`(` 后不是该构造器的合法参数词时，`(` 属于内层类型
   * （如 `heap (i64, bool)`）。参数取值/顺序错误给出针对性诊断（P7：文法层只拒 malformed）。
   */
  private parseRefType(): TypeExpr {
    const ctorTok = this.next();
    const ctor = ctorTok.value as RefCtorName;
    const params: string[] = [];
    const p1 = this.peek(1);
    // P-35 错误恢复：`arena('a) T` / `arena('a, mut) T` 词法层已报 E0105 并丢弃 `'a`，静默闭合避免级联解析报错
    const removedBrandEmpty = ctor === "arena" && this.at("(") && p1.value === ")" && p1.afterRemovedBrand === true;
    const removedBrandBeforeComma = ctor === "arena" && this.at("(") && p1.value === "," && p1.afterRemovedBrand === true;
    const hasParams =
      this.at("(") &&
      ((ctor === "gc" && p1.value === "weak") ||
        (ctor === "arena" && p1.value === "mut") ||
        (ctor === "raw" && p1.value === "mut") ||
        (ctor === "borrow" && p1.value === "mut") ||
        (ctor === "handle" && p1.value === "own") || // P-20：handle(own) T 唯一所有权主柄（弱柄写 handle T）
        (ctor === "shared" && (p1.value === "weak" || SHARED_MODES.has(p1.value))));
    // 参数形态写在不接受它的构造器上（heap(weak) / gc(mut) / raw(own) …）：针对性诊断（提案 §5.3 第 1 条）
    if (!hasParams && !removedBrandEmpty && !removedBrandBeforeComma && this.at("(") && (p1.value === "weak" || p1.value === "mut" || p1.value === "own" || SHARED_MODES.has(p1.value))) {
      const allowed: Record<string, string> = {
        gc: "只接受 `gc(weak)`",
        handle: "只接受 `handle(own)`（唯一所有权主柄；弱柄写 `handle T`）",
        arena: "只接受 `arena(mut)`（品牌语法已随 P-35 移除）",
        raw: "只接受 `raw(mut)`（只读原生指针写 `raw T`）",
        borrow: "只接受 `borrow(mut)`",
        shared: "只接受 Mode 与尾置 `weak`",
      };
      this.error(`\`${ctor}\` ${allowed[ctor] ?? "不接受构造器参数"}，得到 \`${p1.value}\`（\`weak\` 只用于 \`gc\` / \`shared\`）`, p1.span);
    }
    if (removedBrandEmpty) {
      this.next(); // (
      this.next(); // )
    } else if (removedBrandBeforeComma) {
      this.next(); // (
      this.next(); // ,
      if (this.at("mut")) params.push(this.next().value);
      this.expect(")", `\`arena(...)\` 参数表闭合 \`)\``);
    } else if (hasParams) {
      this.next(); // (
      if (ctor === "arena") {
        params.push(this.next().value); // mut
        // P-35 错误恢复：`arena(mut, 'a) T` 丢弃 `'a` 后剩 `, )`，静默跳过逗号避免级联 E0105
        if (this.at(",") && this.peek(1).value === ")" && this.peek(1).afterRemovedBrand) {
          this.next(); // ,
        }
      } else if (ctor === "shared") {
        const first = this.next();
        params.push(first.value);
        if (first.value === "weak") {
          if (this.at(",")) this.error("`shared(...)` 参数顺序：Mode 在前、`weak` 固定尾置（如 `shared(mutex, weak)`）", this.peek().span);
        } else if (this.at(",")) {
          this.next();
          const second = this.peek();
          if (second.value !== "weak") {
            this.error(`\`shared(...)\` 第二参数只能是 \`weak\`，得到 ${describeToken(second)}`, second.span);
          }
          params.push(this.next().value);
        }
      } else {
        params.push(this.next().value); // weak / mut / own
      }
      this.expect(")", `\`${ctor}(...)\` 参数表闭合 \`)\``);
    }
    let nullable: SourceSpan | null = null;
    if (this.at("?")) nullable = this.next().span;
    const inner = this.parseTypeExpr(true);
    if (ctor === "raw") {
      this.warnBareNullableElem(params.includes("mut") ? "raw(mut)" : "raw", inner, nullable !== null);
    }
    const ref: TypeRef = { kind: "TypeRef", ctor, params, inner, span: mergeSpans(ctorTok.span, inner.span) };
    if (nullable === null) return ref;
    return { kind: "TypeNullable", inner: ref, span: ref.span };
  }

  private parseTypeDyn(mode: "mut" | null, start: SourceSpan): TypeExpr {
    this.expect("dyn");
    const target = this.parseTypeName();
    return { kind: "TypeDyn", mode, target, span: mergeSpans(start, target.span) };
  }

  /** TypeParams = "<" GenericParam {"," GenericParam} ">"；GenericParam = ConstGenericParam | PackGenericParam | TypeParam */
  parseTypeParams(): TypeParam[] {
    const params: TypeParam[] = [];
    let seenPack = false;
    this.expect("<");
    this.skipSemis();
    if ((this.at(">") || this.at(">>")) && this.peek().afterRemovedBrand) {
      this.splitShr();
      this.next();
      return params;
    }
    for (;;) {
      if (this.at("...")) {
        const dots = this.next();
        const nameTok = this.expectTypeDeclName("类型参数包名");
        if (seenPack) {
          this.noteParseError("同一泛型参数列表至多声明一个类型参数包", "只保留一个放在末尾的类型参数包 `<...T>`。", mergeSpans(dots.span, nameTok.span));
        }
        seenPack = true;
        if (this.at(":")) {
          const colon = this.next();
          this.noteParseError("类型参数包不允许写约束", "去掉参数包上的 `: 约束`（第一步参数包不带约束）。", colon.span);
          // 吃掉约束便于干净恢复
          this.parseTypeExpr(true);
          while (this.at("|") || this.at("+")) {
            this.next();
            this.parseTypeExpr(true);
          }
        }
        params.push({
          kind: "TypeParam",
          name: nameTok.value,
          bounds: null,
          unionBounds: null,
          isPack: true,
          span: mergeSpans(dots.span, nameTok.span),
        });
      } else if (this.at("const")) {
        const constTok = this.next();
        if (seenPack) {
          this.noteParseError("类型参数包必须是参数列表的最后一项，后面不能再跟其他形参", "把类型参数包 `<...T>` 移到参数列表末尾。", constTok.span);
        }
        const nameTok = this.expectTypeDeclName("常量泛型形参名");
        this.expect(":", "常量泛型形参类型标注 `:`");
        const constType = this.parseTypeName();
        params.push({
          kind: "TypeParam",
          name: nameTok.value,
          bounds: null,
          unionBounds: null,
          isConst: true,
          constType,
          span: mergeSpans(constTok.span, constType.span),
        });
      } else {
        const nameTok = this.expectTypeDeclName("类型形参名");
        if (seenPack) {
          this.noteParseError("类型参数包必须是参数列表的最后一项，后面不能再跟其他形参", "把类型参数包 `<...T>` 移到参数列表末尾。", nameTok.span);
        }
        let bounds: TypeName[] | null = null;
        let unionBounds: TypeExpr[] | null = null;
        if (this.at(":")) {
          this.next();
          // 试探是否为 TypeUnionBound = TypeExpr "|" TypeExpr {"|" TypeExpr} 或 TraitBounds = TypePath {"+" TypePath}
          const first = this.parseTypeExpr(true);
          if (this.at("|")) {
            unionBounds = [first];
            while (this.at("|")) {
              this.next();
              unionBounds.push(this.parseTypeExpr(true));
            }
            if (this.at("+")) {
              bounds = [];
              while (this.at("+")) {
                this.next();
                bounds.push(this.parseTypeName());
              }
              if (this.at("|")) {
                this.error("`+` 约束组合后不能再接 `|`；请将类型并集写在 `+` 之前，如 `i32 | i64 + Hash`", this.peek().span);
              }
            }
          } else if (first.kind === "TypeName") {
            bounds = [first];
            while (this.at("+")) {
              this.next();
              bounds.push(this.parseTypeName());
            }
            if (this.at("|")) {
              this.error("`+` 约束组合后不能再接 `|`；请将类型并集写在 `+` 之前，如 `i32 | i64 + Hash`", this.peek().span);
            }
          } else {
            if (this.at("+")) {
              this.error("`+` 约束组合的每一项必须是 trait、类型集别名或约束别名名", first.span);
            }
            unionBounds = [first];
          }
        }
        params.push({ kind: "TypeParam", name: nameTok.value, bounds, unionBounds, span: nameTok.span });
      }
      if (!this.at(",")) break;
      this.next();
      this.skipSemis();
    }
    this.splitShr();
    this.expect(">", "类型形参列表闭合 `>`");
    return params;
  }

  /** ReturnSpec = TypeExpr ["!" ErrorSpec]；ErrorSpec 空备选 = T! ≡ T ! AnyError */
  /** "!" ErrorSpec：返回位置与类型实参位置共用；空 ErrorSpec = AnyError */
  parseErrorSpecAfterBang(): ErrorSpec {
    const bang = this.expect("!");
    if (this.at("(")) {
      this.next();
      const targets: TypeName[] = [this.parseTypeName()];
      while (this.at("|")) {
        this.next();
        targets.push(this.parseTypeName());
      }
      const close = this.expect(")");
      return { kind: "ErrorUnion", targets, span: mergeSpans(bang.span, close.span) };
    }
    if (this.atTypeNameStart()) {
      const target = this.parseTypeName();
      return { kind: "ErrorSingle", target, span: mergeSpans(bang.span, target.span) };
    }
    return { kind: "ErrorAny", span: bang.span };
  }

  parseReturnSpec(allowPipeAfter = false): ReturnSpec {
    const type = this.parseTypeExpr(allowPipeAfter);
    let error: ErrorSpec | null = null;
    let end = type.span;
    if (this.at("!")) {
      const bang = this.next();
      end = bang.span;
      if (this.at("(")) {
        this.next();
        const targets: TypeName[] = [this.parseTypeName()];
        while (this.at("|")) {
          this.next();
          targets.push(this.parseTypeName());
        }
        const close = this.expect(")");
        error = { kind: "ErrorUnion", targets, span: mergeSpans(bang.span, close.span) };
      } else if (this.atTypeNameStart()) {
        const target = this.parseTypeName();
        error = { kind: "ErrorSingle", target, span: mergeSpans(bang.span, target.span) };
      } else {
        error = { kind: "ErrorAny", span: bang.span };
      }
      end = error.span;
    }
    return { kind: "ReturnSpec", type, error, span: mergeSpans(type.span, end) };
  }

  // ---------------- 基质：参数与函数头（A.3） ----------------

  /** ParamList = Param {"," Param} ["," VariadicParam] | VariadicParam */
  parseParamList(opts: { untyped?: boolean } = {}): { params: Param[]; variadic: VariadicParam | null } {
    const params: Param[] = [];
    let variadic: VariadicParam | null = null;
    this.skipSemis();
    if (this.at(")")) return { params, variadic };
    for (;;) {
      this.skipSemis();
      if (this.at("...")) {
        const dots = this.next();
        const name = this.expectIdent("可变参数名");
        this.expect(":");
        const type = this.parseTypeExpr();
        variadic = { kind: "VariadicParam", name: name.value, type, span: mergeSpans(dots.span, type.span) };
        break;
      }
      params.push(this.parseParam(opts.untyped === true));
      if (!this.at(",")) break;
      this.next();
    }
    return { params, variadic };
  }

  /** untyped：闭包参数可省略类型（ClosureParam，2026-10-25 1C G7；能否省略由语义层按期望函数类型判定） */
  private parseParam(untyped = false): Param {
    const start = this.peek().span;
    let mode: "mut" | "own" | null = null;
    // `&self` / `&mut self`：剥掉 `&`，后面的 mut 仍按参数模态读。
    if (this.at("&")) {
      const amp = this.peek();
      this.note(E0101, "禁用 `&self` / `&mut` 形参。", FIX_E0101, amp.span);
      this.next();
    }
    if (this.atAny(["mut", "own"])) mode = this.next().value as "mut" | "own";
    if (this.at("self")) {
      const selfTok = this.next();
      return { kind: "Param", mode, name: "self", isSelf: true, type: null, default: null, span: mergeSpans(start, selfTok.span) };
    }
    const name = this.expectIdent("形参名");
    if (untyped && !this.at(":")) {
      return { kind: "Param", mode, name: name.value, isSelf: false, type: null, default: null, span: mergeSpans(start, name.span) };
    }
    this.expect(":", "形参类型标注 `:`（签名禁止省略类型，§2.1）");
    const type = this.parseTypeExpr();
    let def: Expr | null = null;
    let end = type.span;
    if (this.at("=")) {
      this.next();
      def = this.parseExpr(0);
      end = def.span;
    }
    return { kind: "Param", mode, name: name.value, isSelf: false, type, default: def, span: mergeSpans(start, end) };
  }

  /** 解析函数尾随契约子句（requires / ensures），供 FnDecl 与 SpinFnDecl 共用 */
  parseContractClauses(): ContractClause[] {
    const contracts: ContractClause[] = [];
    for (;;) {
      this.skipSemis();
      if (this.at("requires")) {
        const req = this.next();
        const expr = this.parseCondExpr();
        let elseExpr: Expr | null = null;
        let end = expr.span;
        if (this.at("else")) {
          this.next();
          elseExpr = this.parseCondExpr();
          end = elseExpr.span;
        }
        contracts.push({ kind: "RequiresClause", expr, elseExpr, span: mergeSpans(req.span, end) });
      } else if (this.at("ensures")) {
        const ens = this.next();
        const expr = this.parseCondExpr();
        contracts.push({ kind: "EnsuresClause", expr, span: mergeSpans(ens.span, expr.span) });
      } else {
        break;
      }
    }
    return contracts;
  }

  /** 解析单条 decreases 子句（R14 附录 A DecreasesClause）；供循环头与函数头共用 */
  parseDecreasesClause(): Expr[] {
    const kw = this.next(); // 消费上下文关键字 decreases
    if (this.at("{") || this.at("}") || this.atEof() || this.peek().kind === "semi") {
      this.noteParseError(
        "`decreases` 子句至少须包含一个整型表达式（R14 DecreasesClause）",
        "在 `decreases` 后补充递减测度表达式（多个分量以 `,` 分隔）。",
        kw.span,
      );
      return [];
    }
    const exprs: Expr[] = [this.parseCondExpr()];
    while (this.at(",")) {
      this.next();
      this.skipSemis();
      exprs.push(this.parseCondExpr());
    }
    return exprs;
  }

  /** 解析 while / for 循环头尾随的 { InvariantClause } [ DecreasesClause ] 并吸收与 `{` 间的换行 */
  parseLoopClauses(): { invariants?: Expr[]; decreases?: Expr[] } {
    const invariants: Expr[] = [];
    let decreases: Expr[] | undefined;
    for (;;) {
      this.skipSemis();
      if (this.at("invariant")) {
        const kw = this.next();
        const expr = this.parseCondExpr();
        if (decreases !== undefined) {
          this.noteParseError(
            "循环 `invariant` 子句必须写在 `decreases` 子句之前（R14 附录 A）",
            "将所有 `invariant` 子句移到 `decreases` 子句之前。",
            kw.span,
          );
        } else {
          invariants.push(expr);
        }
      } else if (this.peek().kind === "ident" && this.peek().value === "decreases") {
        const kw = this.peek();
        const exprs = this.parseDecreasesClause();
        if (decreases !== undefined) {
          this.noteParseError(
            "同一循环至多只能有一条 `decreases` 子句（R14 附录 A）",
            "将多个停机测度合并为单条字典序列表，例如 `decreases a, b`。",
            kw.span,
          );
        } else {
          decreases = exprs;
        }
      } else {
        break;
      }
    }
    this.skipSemis();
    return {
      ...(invariants.length > 0 ? { invariants } : {}),
      ...(decreases !== undefined && decreases.length > 0 ? { decreases } : {}),
    };
  }

  /** 解析 `@spin error("literal")` 语句（R19 §5.4 / P-30 F.6 #5，仅允许双引号 StringLit） */
  parseSpinErrorStmt(): Stmt {
    const at = this.next(); // @
    const spinTok = this.expectIdent("`spin`");
    if (spinTok.value !== "spin") {
      this.error(`\`@\` 后期望 \`spin\`，得到 \`${spinTok.value}\``, spinTok.span);
    }
    const errKw = this.expect("error", "`@spin` 后期望 `error`");
    this.expect("(", "`@spin error` 后期望 `(`");
    const msgTok = this.peek();
    if (msgTok.kind !== "string") {
      this.error(`\`@spin error\` 参数必须是双引号字符串字面量，得到 ${describeToken(msgTok)}`, msgTok.span);
    } else if (msgTok.rawString === true) {
      this.noteParseError(
        "`@spin error` 参数须使用普通双引号字符串字面量 `\"...\"`，不支持反引号原始串（R14 SpinErrorStmt / R19 §5.4）",
        "将反引号字符串改写为双引号字符串字面量。",
        msgTok.span,
      );
    }
    this.next();
    const close = this.expect(")", "`@spin error(...)` 闭合 `)`");
    void errKw;
    return {
      kind: "SpinErrorStmt",
      message: msgTok.value,
      span: mergeSpans(at.span, close.span),
    };
  }

  /**
   * FnHeader [Block]：fn 声明 / const fn / @spin fn / trait 方法 / impl 方法共用（isIter / isConst / isSpin 由调用方
   * 按首关键字分发给出；契约行尾冗余 ASI semi 在此跳过）。
   */
  parseFnDecl(
    vis: Visibility | null,
    isIter: boolean,
    isAsync = false,
    attrs: readonly Attribute[] = [],
    isConst = false,
    isSpin = false,
    spinStart?: SourceSpan,
  ): TopDecl {
    const fnTok = this.expect("fn");
    // P-31 #19：内建蓝图中的 @operator / builtin_op 函数允许省略函数名，用户代码仍必填（报 E0105）
    const hasOpOrBuiltinOp = attrs.some(
      (a) => a.name === "operator" || (a.name === "builtin" && a.args[0]?.text === "builtin_op"),
    );
    const nameVal =
      this.allowBuiltinAttr && hasOpOrBuiltinOp && (this.at("(") || this.at("<"))
        ? ""
        : this.allowBuiltinAttr && this.at("as")
          ? this.next().value
          : this.expectIdent("函数名").value;
    const typeParams = this.at("<") ? this.parseTypeParams() : [];
    this.expect("(", "形参列表 `(`");
    const { params, variadic } = this.parseParamList();
    this.expect(")", "形参列表闭合 `)`");
    let ret: ReturnSpec | null = null;
    if (this.at("->")) {
      this.next();
      ret = this.parseReturnSpec();
      if (isConst && ret.error !== null) {
        this.noteParseError("`const fn` 返回类型不能携带错误联合 `! E`（R14 ConstFnDecl）", "将返回类型改为纯 `TypeExpr`。", ret.error.span);
      } else if (isIter && ret.error !== null) {
        this.noteParseError("`iter fn` 产出类型不能携带错误联合 `! E`（R01 §6.2 / R14 IterReturnSpec）", "将产出类型改为纯 `TypeExpr`（不含 `! E`）。", ret.error.span);
      }
    } else if (isConst) {
      this.noteParseError("`const fn` 必须显式标注返回类型 `-> TypeExpr`（R14 ConstFnDecl）", "在形参列表后补充 `-> 返回类型`。", this.peek().span);
    } else if (isIter) {
      this.noteParseError("`iter fn` 必须显式标注产出元素类型 `-> TypeExpr`（R01 §6.2 / R14 IterFnDecl）", "在形参列表后补充 `-> 元素类型`。", this.peek().span);
    }
    let mask: string[] | null = null;
    const contracts: ContractClause[] = [];
    let decreases: Expr[] | undefined;
    let decreasesSpan: SourceSpan | null = null;
    for (;;) {
      this.skipSemis(); // C1.2 已固化：契约行尾注入的冗余 semi 在此吸收
      if (this.at("mask") && mask === null && contracts.length === 0 && decreases === undefined) {
        const maskTok = this.next();
        this.expect("[");
        mask = [this.expectIdent("mask 能力名").value];
        while (this.at(",")) {
          this.next();
          mask.push(this.expectIdent("mask 能力名").value);
        }
        const closeMask = this.expect("]");
        if (isConst) {
          this.noteParseError("`const fn` 不允许带 `mask [...]` 子句（R14 ConstFnDecl）", "删除 `mask [...]` 子句。", mergeSpans(maskTok.span, closeMask.span));
        } else if (isSpin) {
          this.noteParseError("`@spin fn` 不允许带 `mask [...]` 子句（R14 SpinFnDecl / R19 §5.1）", "删除 `@spin fn` 上的 `mask [...]` 子句。", mergeSpans(maskTok.span, closeMask.span));
        }
      } else if (this.at("requires") || this.at("ensures")) {
        const kw = this.peek();
        const parsed = this.parseContractClauses();
        if (decreases !== undefined) {
          this.noteParseError(
            "函数契约子句（`requires` / `ensures`）必须写在 `decreases` 子句之前（R14 附录 A）",
            "将所有 `requires` / `ensures` 子句移到 `decreases` 子句之前。",
            kw.span,
          );
        } else {
          contracts.push(...parsed);
        }
      } else if (this.peek().kind === "ident" && this.peek().value === "decreases") {
        const kw = this.peek();
        const exprs = this.parseDecreasesClause();
        if (decreases !== undefined) {
          this.noteParseError(
            "同一函数至多只能有一条 `decreases` 子句（R14 附录 A）",
            "将多个停机测度合并为单条字典序列表，例如 `decreases a, b`。",
            kw.span,
          );
        } else {
          decreases = exprs;
          decreasesSpan = exprs.length > 0 ? mergeSpans(kw.span, exprs[exprs.length - 1]!.span) : kw.span;
        }
      } else {
        break;
      }
    }
    this.skipSemis(); // 头与块之间（块另起一行时 ASI 注入的冗余 semi）
    const body = this.at("{") ? this.parseBlock() : null;
    if (isConst) {
      if (this.file.endsWith(".jni")) {
        if (body !== null) {
          this.noteParseError(
            "`.jni` 蓝图文件中的 `const fn` 只能声明无体签名，禁止编写函数体（R05 §1 / R19 §3）",
            "请将 `const fn` 函数体移至配对的 `.jn` 实现文件，在 `.jni` 中仅保留签名。",
            body.span,
          );
        }
      } else if (body === null) {
        this.noteParseError("`const fn` 必须有函数体块 `{ ... }`（R14 ConstFnDecl）", "为 `const fn` 补充函数体 `{ ... }`。", this.peek().span);
      }
    }
    if (isSpin) {
      if (this.file.endsWith(".jni")) {
        if (body !== null) {
          this.noteParseError(
            "`.jni` 蓝图文件中的 `@spin fn` 只能声明无体签名，禁止编写函数体（R05 §1 / R19 §5.1）",
            "请将 `@spin fn` 函数体移至配对的 `.jn` 实现文件，在 `.jni` 中仅保留签名。",
            body.span,
          );
        }
      } else if (body === null) {
        this.noteParseError("`@spin fn` 必须有函数体块 `{ ... }`（R14 SpinFnDecl / R19 §5.1）", "为 `@spin fn` 补充函数体 `{ ... }`。", this.peek().span);
      }
    }
    if (decreases !== undefined) {
      const dSpan = decreasesSpan ?? fnTok.span;
      if (this.file.endsWith(".jni")) {
        this.noteParseError(
          "函数 `decreases` 子句属于停机证明实现细节，只能写在 `.jn` 实现侧，不能写在 `.jni` 蓝图声明中（R05 §2.2）",
          "将 `decreases` 子句移至配对 `.jn` 文件的函数实现头。",
          dSpan,
        );
      } else if (isConst) {
        this.noteParseError(
          "`const fn` 不允许带 `decreases` 子句（R14 附录 A）",
          "删除 `const fn` 上的 `decreases` 子句。",
          dSpan,
        );
      } else if (isSpin) {
        this.noteParseError(
          "`@spin fn` 不允许带 `decreases` 子句（R14 附录 A）",
          "删除 `@spin fn` 上的 `decreases` 子句。",
          dSpan,
        );
      } else if (body === null) {
        this.noteParseError(
          "无函数体的抽象声明不允许带 `decreases` 子句（R14 附录 A）",
          "将 `decreases` 子句写在带函数体的 `.jn` 实现方法上。",
          dSpan,
        );
      }
    }
    const lastDec = decreases?.at(-1);
    const lastClause = contracts.at(-1);
    const end = body?.span ?? lastDec?.span ?? lastClause?.span ?? ret?.span ?? this.peek(-1).span;
    return {
      kind: "FnDecl",
      attrs,
      vis,
      ...(isSpin ? { isSpin: true } : {}),
      ...(isConst ? { isConst: true } : {}),
      isIter,
      isAsync,
      name: nameVal,
      typeParams,
      params,
      variadic,
      ret,
      mask,
      contracts,
      ...(decreases !== undefined && decreases.length > 0 ? { decreases } : {}),
      body,
      span: mergeSpans(attrs[0]?.span ?? spinStart ?? fnTok.span, end),
    };
  }

  // ---------------- 基质：属性（next/00 §2.4、next/09） ----------------

  /** 解析单个属性（供 AttributeList 与 AnnotatedStmt 共用） */
  parseAttribute(): Attribute {
    const at = this.next();
    const name = this.expectIdent("属性名");
    const args: { key?: string; kind: "string" | "ident" | "literal"; text: string }[] = [];
    let hasParens = false;
    let end = name.span;
    if (this.at("(")) {
      hasParens = true;
      this.next();
      if (!this.at(")")) {
        for (;;) {
          let key: string | undefined;
          if (this.peek().kind === "ident" && this.peek(1).value === "=") {
            key = this.next().value;
            this.next(); // =
          }
          const t = this.next();
          if (t.kind === "string") args.push(key !== undefined ? { key, kind: "string", text: t.value } : { kind: "string", text: t.value });
          else if (t.kind === "ident") args.push(key !== undefined ? { key, kind: "ident", text: t.value } : { kind: "ident", text: t.value });
          else if (t.kind === "int" || t.kind === "float" || t.kind === "char" || t.value === "true" || t.value === "false") {
            args.push(key !== undefined ? { key, kind: "literal", text: t.value } : { kind: "literal", text: t.value });
          } else this.error(`属性参数只能是字面量或标识符，得到 ${describeToken(t)}`, t.span);
          if (!this.at(",")) break;
          this.next();
        }
      }
      end = this.expect(")", "属性参数表闭合 `)`").span;
    }
    const attr: Attribute = { kind: "Attribute", name: name.value, args, hasParens, span: mergeSpans(at.span, end) };
    this.skipSemis();
    return attr;
  }

  /** AttributeList = Attribute {Attribute}；Attribute = "@" Ident ["(" [AttrArg {"," AttrArg}] ")"]。`@spin` 不在此列 */
  parseAttributeList(): Attribute[] {
    const attrs: Attribute[] = [];
    while (this.at("@") && this.peek(1).value !== "spin") {
      attrs.push(this.parseAttribute());
    }
    return attrs;
  }

  /** 记录属性附着/形态错误（供 core_stmt AnnotatedStmt 使用） */
  noteAttrError(message: string, span: SourceSpan): void {
    this.note(E0112, message, FIX_E0112, span);
  }

  /** 解码字符串字面量（普通双引号或规范化反引号串）为实际字符串值（统一委托 core/string_lit.ts） */
  private decodeStringValue(raw: string): string {
    return decodeJennyStringLit(raw);
  }

  /** 按 next/09 登记表校验名字、附着位置与参数形态（E0112）；vnext 状态由特性门禁报 E0109 */
  checkAttributes(
    attrs: readonly Attribute[],
    position: "FnDecl" | "StructDecl" | "EnumDecl" | "ErrorDecl" | "TraitDecl" | "TypeAliasDecl" | "ConstDecl" | "StaticDecl" | "Stmt" | null,
  ): void {
    let seenVerify = false;
    for (const a of attrs) {
      const spec = ATTRIBUTES.find((x) => x.name === a.name);
      if (spec === undefined) {
        this.note(E0112, `属性 \`@${a.name}\` 未在 next/09 登记。`, FIX_E0112, a.span);
        continue;
      }
      if (a.name === "builtin" && !this.allowBuiltinAttr) {
        this.note(E0112, `属性 \`@builtin\` 仅限语言内建声明（ownerPkg === "<builtin>"）使用，用户代码禁止使用。`, FIX_E0112, a.span);
        continue;
      }
      if (spec.status === "退役" || spec.status === "预留" || spec.status === "保留名") {
        const why = spec.status === "退役" ? "已退役" : spec.status === "预留" ? "仅为预留名，尚无语义" : "是保留名，不是普通属性";
        this.note(E0112, `属性 \`@${a.name}\` ${why}（next/09）。`, FIX_E0112, a.span);
        continue;
      }
      if (position === null || !spec.positions.includes(position)) {
        this.note(E0112, `属性 \`@${a.name}\` 不能附着在此处（登记位置：${spec.positions.join(" / ")}）。`, FIX_E0112, a.span);
      }
      if (spec.category === "实现" && this.file.endsWith(".jni")) {
        this.note(E0112, `实现属性 \`@${a.name}\` 只允许写在 .jn 实现文件上，不能写在 .jni 蓝图上（next/09 §3）。`, FIX_E0112, a.span);
      }
      if (a.name === "verify") {
        if (seenVerify) {
          this.note(E0112, "同一声明不允许重复标注 `@verify`（R16）。", FIX_E0112, a.span);
          continue;
        }
        seenVerify = true;
      }
      const shapeOk =
        spec.arg === "none" ? (!a.hasParens || a.args.length === 0) && a.args.every((x) => x.key === undefined)
        : spec.arg === "string" ? a.args.length === 1 && a.args[0].kind === "string" && a.args[0].key === undefined
        : spec.arg === "opt_string"
          ? ((!a.hasParens || a.args.length === 0) || (a.args.length === 1 && a.args[0].kind === "string" && a.args[0].key === undefined))
        : spec.arg === "ident" ? a.args.length === 1 && a.args[0].kind === "ident" && a.args[0].key === undefined
        : spec.arg === "kv" ? a.args.length >= 1 && a.args[0].kind === "ident" && a.args[0].key === undefined && a.args.slice(1).every((x) => x.key !== undefined)
        : true;
      if (!shapeOk) {
        this.note(E0112, `属性 \`@${a.name}\` 参数形态不符（登记为 ${spec.arg}）。`, FIX_E0112, a.span);
        continue;
      }
      if (a.name === "verify" && a.args.length === 1) {
        const lv = this.decodeStringValue(a.args[0]!.text);
        if (lv !== "panic_free" && lv !== "contracts" && lv !== "full") {
          this.note(E0112, `属性 \`@verify\` 档位只允许 "panic_free"、"contracts" 或 "full"，收到 "${lv}"（R16）。`, FIX_E0112, a.span);
          continue;
        }
      }
      if (a.name === "std_fmt_sink" && a.args.length === 1) {
        const mode = this.decodeStringValue(a.args[0]!.text);
        if (mode !== "write" && mode !== "writeln") {
          this.note(E0112, `属性 \`@std_fmt_sink\` 参数只允许 "write" 或 "writeln"，收到 "${mode}"（R16）。`, FIX_E0112, a.span);
          continue;
        }
      }
      // P-07 §3.4.2 / P-02 §5.1 / R16：@safe / @trusted / @unsafe_api / @safe_send / @safe_sync / @extern / @export_c 字符串参数非空校验
      if (
        (a.name === "safe" || a.name === "trusted" || a.name === "unsafe_api" || a.name === "safe_send" || a.name === "safe_sync" || a.name === "extern" || a.name === "export_c") &&
        a.args.length === 1 &&
        this.decodeStringValue(a.args[0]!.text) === ""
      ) {
        this.note(E0112, `属性 \`@${a.name}\` 的说明或符号名参数不能为空字符串（R16）。`, FIX_E0112, a.span);
        continue;
      }
      if (a.name === "builtin") {
        const schemaErr = validateBuiltinAttrSchema(a, position);
        if (schemaErr !== null) {
          this.note(E0112, `属性 \`@builtin\` 违反封闭 Schema：${schemaErr}`, FIX_E0112, a.span);
        }
      }
    }
  }

  // ---------------- 基质：模式（A.6） ----------------

  parsePattern(): Pattern {
    const tok = this.peek();
    if (tok.value === "_") {
      this.next();
      return { kind: "PatternWildcard", span: tok.span };
    }
    if (tok.kind === "int" || tok.kind === "float" || tok.kind === "string" || tok.kind === "char") {
      this.next();
      return { kind: "PatternLiteral", litKind: tok.kind, value: tok.value, span: tok.span };
    }
    if (tok.value === "true" || tok.value === "false") {
      this.next();
      return { kind: "PatternLiteral", litKind: "bool", value: tok.value, span: tok.span };
    }
    if (tok.value === "null") {
      this.next();
      return { kind: "PatternLiteral", litKind: "null", value: tok.value, span: tok.span };
    }
    // TuplePattern = "(" Pattern "," Pattern {"," Pattern} ")" | "(" Pattern ")"；() 报 E0105（P-29）
    if (tok.value === "(") {
      this.next();
      this.skipSemis();
      if (this.at(")")) {
        const close = this.next();
        const sp = mergeSpans(tok.span, close.span);
        this.noteParseError("`()` 不是类型也不是表达式；无值写 `void`", "元组模式至少包含两项，如 `(a, b)`；无值请改用 `void`。", sp);
        return { kind: "PatternWildcard", span: sp };
      }
      const items: Pattern[] = [this.parsePattern()];
      while (this.at(",")) {
        this.next();
        this.skipSemis();
        items.push(this.parsePattern());
      }
      const close = this.expect(")");
      if (items.length === 1) return { ...items[0]!, span: mergeSpans(tok.span, close.span) };
      return { kind: "PatternTuple", items, span: mergeSpans(tok.span, close.span) };
    }
    if (tok.value === "val" || tok.value === "own") {
      const modeTok = this.next();
      const name = this.expectIdent("绑定名");
      return {
        kind: "PatternBinding",
        mode: modeTok.value as "val" | "own",
        name: name.value,
        span: mergeSpans(modeTok.span, name.span),
      };
    }
    // some / ok / err：上下文关键字，仅当其后紧跟 `(` 时是结果 / 可空模式（2026-10-25 E1）
    if ((tok.value === "some" || tok.value === "ok" || tok.value === "err") && this.peek(1).value === "(") {
      this.next();
      this.expect("(");
      const inner = this.parsePattern();
      const close = this.expect(")");
      const kind = tok.value === "some" ? "PatternSome" : tok.value === "ok" ? "PatternOk" : "PatternErr";
      return { kind, inner, span: mergeSpans(tok.span, close.span) } as Pattern;
    }
    // TypePath ["(" PatternList ")" | "{" FieldPatternList "}"]
    // 消歧（EBNF 重叠）：裸 Ident 按绑定模式（§5.1），后跟 . / :: / < / ( / { 按变体路径
    if (
      tok.kind === "ident" &&
      ![".", "::", "<", "(", "{"].includes(this.peek(1).value)
    ) {
      this.next();
      return { kind: "PatternBinding", mode: null, name: tok.value, span: tok.span };
    }
    const type = this.parseTypeName();
    if (this.at("(")) {
      this.next();
      const items: Pattern[] = [];
      this.skipSemis();
      if (!this.at(")")) {
        for (;;) {
          items.push(this.parsePattern());
          if (!this.at(",")) break;
          this.next();
          this.skipSemis();
        }
      }
      const close = this.expect(")");
      return { kind: "PatternVariant", type, tuple: items, record: null, span: mergeSpans(type.span, close.span) };
    }
    // 记录模式 `{ ... }` 与条件位置块起始的歧义同 StructInit。S1-1 裁定：
    //   guard 条件位无条件采纳（`else` 显式分隔分支块）；
    //   if/while 等其余条件位：能解析为非空 FieldPatternList、闭合 `}` 后紧跟
    //   `{`/`&&`/`||`/`)`，且整体条件最终接分支块 `{` 才采纳；否则回退作块起始。
    if (this.at("{") && this.suppressStructInit) {
      const m = this.mark();
      try {
        this.next();
        const fields: FieldPattern[] = [];
        this.skipSemis();
        if (!this.at("}")) {
          for (;;) {
            fields.push(this.parseFieldPattern());
            if (!this.at(",")) break;
            this.next();
            this.skipSemis();
          }
        }
        const close = this.expect("}");
        const mFollow = this.mark();
        this.skipSemis();
        const followTok = this.peek();
        const follow = followTok.value;
        const isLoopClauseFollow = follow === "invariant" || (followTok.kind === "ident" && followTok.value === "decreases");
        const adopt = this.guardCond
          ? true
          : fields.length > 0 &&
            (follow === "{" ||
              ((follow === "&&" || follow === "||" || follow === ")" || isLoopClauseFollow) && this.condEndsWithBlock()));
        this.reset(mFollow);
        if (adopt) {
          return { kind: "PatternVariant", type, tuple: null, record: fields, span: mergeSpans(type.span, close.span) };
        }
        this.reset(m);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
        this.reset(m);
      }
    }
    if (this.at("{") && !this.suppressStructInit) {
      this.next();
      const fields: FieldPattern[] = [];
      this.skipSemis();
      if (!this.at("}")) {
        for (;;) {
          fields.push(this.parseFieldPattern());
          if (!this.at(",")) break;
          this.next();
          this.skipSemis();
        }
      }
      const close = this.expect("}");
      return { kind: "PatternVariant", type, tuple: null, record: fields, span: mergeSpans(type.span, close.span) };
    }
    return { kind: "PatternVariant", type, tuple: null, record: null, span: type.span };
  }

  private parseFieldPattern(): FieldPattern {
    const start = this.peek().span;
    let mode: "val" | "own" | null = null;
    if (this.atAny(["val", "own"])) mode = this.next().value as "val" | "own";
    const name = this.expectIdent("字段模式名");
    if (this.at(":")) {
      this.next();
      const pattern = this.parsePattern();
      return { kind: "FieldPattern", mode, name: name.value, pattern, span: mergeSpans(start, pattern.span) };
    }
    return { kind: "FieldPattern", mode, name: name.value, pattern: null, span: mergeSpans(start, name.span) };
  }

  // ---------------- 基质：FieldInit / ArgList（构造与调用共用） ----------------

  /**
   * "{" [InitList] "}"：按构造头种类解析（S4 合并构造文法）——记录头读字段初始化
   * （`{ field }` 简写）；标量 / 数组头读位置初始化，或单个 `fill: v`。种类与个数是否
   * 匹配由语义阶段判定（E0314）。
   */
  parseInitList(headKind: ConstructHead["kind"]): { init: InitList; close: Token } {
    this.expect("{");
    this.skipSemis();
    let init: InitList;
    if (this.at("}")) {
      init = headKind === "RecordHead" ? { kind: "FieldInits", items: [] } : { kind: "PosInits", items: [] };
    } else if (headKind !== "RecordHead" && this.peek().value === "fill" && this.peek(1).value === ":") {
      this.next();
      this.next();
      init = { kind: "FillInit", value: this.parseExpr(0) };
    } else if (headKind === "RecordHead") {
      const items: FieldInit[] = [];
      for (;;) {
        const name = this.expectIdent("字段名");
        let value: Expr | null = null;
        let end = name.span;
        if (this.at(":")) {
          this.next();
          value = this.parseExpr(0);
          end = value.span;
        }
        items.push({ kind: "FieldInit", name: name.value, value, span: mergeSpans(name.span, end) });
        if (!this.at(",")) break;
        this.next();
        this.skipSemis();
      }
      init = { kind: "FieldInits", items };
    } else {
      const items: Expr[] = [];
      for (;;) {
        items.push(this.parseExpr(0));
        if (!this.at(",")) break;
        this.next();
        this.skipSemis();
      }
      init = { kind: "PosInits", items };
    }
    this.skipSemis();
    const close = this.expect("}");
    return { init, close };
  }

  /** ArgList = Arg {"," Arg}；Arg = [Ident ":"] ["mut"|"own"] Expr（core/02 §2.1） */
  parseCallArgs(): CallArg[] {
    const args: CallArg[] = [];
    this.skipSemis();
    if (this.at(")")) return args;
    for (;;) {
      const start = this.peek().span;
      let name: string | null = null;
      if (this.peek().kind === "ident" && this.peek(1).value === ":") {
        name = this.next().value;
        this.next(); // :
      }
      // own/mut 是关键字，必须在 parseExpr 之前吃掉。f(own x) 的 own 记在 mode 上，
      // 不再让 nud 把它做成 OwnExpr，否则打印往返会变成 f(own own x)。
      let mode: "mut" | "own" | null = null;
      if (this.at("mut") || this.at("own")) {
        mode = this.next().value as "mut" | "own";
        if (mode === "own" && this.at("own")) this.note(E0223, "`own` 连续叠用。", FIX_E0223, this.peek().span);
      }
      const value = this.parseExpr(0);
      args.push({ kind: "CallArg", name, mode, value, span: mergeSpans(start, value.span) });
      if (!this.at(",")) break;
      this.next();
      this.skipSemis();
    }
    return args;
  }

  // ---------------- 工具 ----------------

  /** 已消费 token 回看（供特性 handler 取上一个 token 的 span） */
  spanOfLast(): SourceSpan {
    return this.tokens[Math.max(0, this.pos - 1)].span;
  }
}

// ---------------------------------------------------------------------------
// 描述辅助
// ---------------------------------------------------------------------------

function describeToken(t: Token): string {
  if (t.kind === "eof") return "文件末尾";
  return `\`${t.value}\`（${t.kind}，${t.span.startLine}:${t.span.startCol}）`;
}

function firstTokenText(expr: Expr): string {
  switch (expr.kind) {
    case "IdentExpr":
      return expr.name;
    case "LiteralExpr":
      return expr.value;
    default:
      return expr.kind;
  }
}

// ---------------------------------------------------------------------------
// 入口：默认注册表（消费 syntax/index.gen.ts 生成式注册表）
// ---------------------------------------------------------------------------

let defaultRegistry: Registry | null = null;
/** 统一复位入口（`state_reset.ts`）：丢掉惰性缓存，下次 `getRegistry()` 重建（由生成式特性表一次建成，重建结果相同） */
export function resetParserRegistry(): void {
  defaultRegistry = null;
}
export function getRegistry(): Registry {
  defaultRegistry ??= buildRegistry(features);
  return defaultRegistry;
}

const BUILTIN_STRUCT_ENUM_KINDS = new Set([
  "scalar",
  "view",
  "literal_str",
  "opaque_struct",
  "builtin_struct",
  "builtin_enum",
  "error_root",
  "type_ctor",
  "ref_ctor",
]);
const BUILTIN_SYNTAX_ENUM = new Set([
  "[N]T",
  "[]T",
  "mut []T",
  "T?",
  "(T0, T1, ...)",
  "T ! E",
  "dyn Trait",
  "heap T",
  "gc T",
  "gc(weak) T",
  "handle(own) T",
  "handle T",
  "borrow T",
  "borrow(mut) T",
  "arena T",
  "arena(mut) T",
  "arena str",
  "arena []T",
  "arena(mut) []T",
  "shared T",
  "raw T",
  "raw(mut) T",
]);
const BUILTIN_OWNERSHIP_ENUM = new Set([
  "TrivialCopy",
  "SharedValue",
  "UniqueMove",
  "Structural",
  "View",
]);
const BUILTIN_DROP_ENUM = new Set(["NeedsDrop", "NoDrop"]);
const BUILTIN_LAYOUT_ENUM = new Set([
  "fields",
  "scalar(1)",
  "scalar(2)",
  "scalar(4)",
  "scalar(8)",
  "array(T, N)",
  "inline_buf",
  "nullable(T)",
  "result(T, E)",
  "enum",
]);
const BUILTIN_TRAIT_KINDS = new Set(["marker_trait", "builtin_trait", "error_base", "error_parent_base"]);
const BUILTIN_ERROR_TYPE_KEYS = new Set([
  "builtin.BoundsError",
  "builtin.CastError",
  "builtin.StrError",
  "builtin.FmtError",
  "builtin.ArenaError",
  "builtin.HandleError",
]);
const BUILTIN_FN_KINDS = new Set(["builtin_fn", "method_meta", "builtin_op", "type_query", "builtin_default"]);
const BUILTIN_OP_NAMES = new Set(["index_place", "index_mut_place", "slice_range"]);
const BUILTIN_TYPE_ALIAS_KINDS = new Set(["type_set", "target_alias"]);

function validateBuiltinCommonMeta(k: string, v: string): string | null | undefined {
  if (k === "stage") {
    return v === "mvp" || v === "vnext" ? null : `非法 stage 值 "${v}"（仅限 "mvp" | "vnext"）`;
  }
  return undefined;
}

export function validateBuiltinAttrSchema(attr: Attribute, position: string | null): string | null {
  if (attr.args.length === 0 || attr.args[0].kind !== "ident" || attr.args[0].key !== undefined) {
    return "首个参数必须为无键名的子类别标识符 kind";
  }
  const kind = attr.args[0].text;
  const kvMap = new Map<string, string>();
  for (let i = 1; i < attr.args.length; i++) {
    const arg = attr.args[i];
    if (!arg.key) return `第 ${i + 1} 个参数必须为 key = "value" 形式`;
    if (kvMap.has(arg.key)) return `重复的键值参数 \`${arg.key}\``;
    const rawVal = arg.kind === "string" ? decodeJennyStringLit(arg.text) : arg.text;
    kvMap.set(arg.key, rawVal);
  }

  if (position === "StructDecl" || position === "EnumDecl") {
    if (!BUILTIN_STRUCT_ENUM_KINDS.has(kind)) {
      return `${position} 不允许 @builtin(${kind}) 子类别`;
    }
    for (const [k, v] of kvMap) {
      const common = validateBuiltinCommonMeta(k, v);
      if (common !== undefined) { if (common !== null) return common; continue; }
      if (k === "syntax") {
        if (!BUILTIN_SYNTAX_ENUM.has(v)) return `非法 syntax 值 "${v}"`;
      } else if (k === "ownership") {
        if (!BUILTIN_OWNERSHIP_ENUM.has(v)) return `非法 ownership 值 "${v}"`;
      } else if (k === "drop") {
        if (!BUILTIN_DROP_ENUM.has(v)) return `非法 drop 值 "${v}"`;
      } else if (k === "layout") {
        if (!BUILTIN_LAYOUT_ENUM.has(v)) return `非法 layout 值 "${v}"`;
      } else if (k === "ieee_cmp") {
        if (kind !== "scalar" || (v !== "true" && v !== "false")) {
          return `ieee_cmp 仅允许用于 @builtin(scalar) 且值为 "true" | "false"`;
        }
      } else {
        return `${position} 的 @builtin(${kind}) 不允许未知键 \`${k}\``;
      }
    }
    return null;
  }

  if (position === "TraitDecl") {
    if (!BUILTIN_TRAIT_KINDS.has(kind)) {
      return `TraitDecl 不允许 @builtin(${kind}) 子类别`;
    }
    for (const [k, v] of kvMap) {
      const common = validateBuiltinCommonMeta(k, v);
      if (common !== undefined) { if (common !== null) return common; continue; }
      if (k === "auto_derive") {
        if (v !== "true" && v !== "false") return `非法 auto_derive 值 "${v}"（仅限 "true" | "false"）`;
      } else {
        return `TraitDecl 的 @builtin(${kind}) 不允许未知键 \`${k}\``;
      }
    }
    return null;
  }

  if (position === "ErrorDecl") {
    if (kind !== "builtin_error") {
      return `ErrorDecl 仅允许 @builtin(builtin_error)`;
    }
    const tk = kvMap.get("type_key");
    if (!tk || !BUILTIN_ERROR_TYPE_KEYS.has(tk)) {
      return `ErrorDecl 的 @builtin(builtin_error) 必须指定合法的 type_key 参数`;
    }
    for (const [k, v] of kvMap) {
      if (k === "type_key") continue;
      const common = validateBuiltinCommonMeta(k, v);
      if (common !== undefined) { if (common !== null) return common; continue; }
      return `ErrorDecl 的 @builtin(builtin_error) 不允许未知键 \`${k}\``;
    }
    return null;
  }

  if (position === "FnDecl") {
    if (!BUILTIN_FN_KINDS.has(kind)) {
      return `FnDecl 不允许 @builtin(${kind}) 子类别`;
    }
    if (kind === "builtin_fn" || kind === "method_meta") {
      for (const [k, v] of kvMap) {
        const common = validateBuiltinCommonMeta(k, v);
        if (common !== undefined) { if (common !== null) return common; continue; }
        if (k === "ret_view") {
          const valid =
            kind === "builtin_fn"
              ? (v === "selfIn" || v === "selfPlace" || v === "static")
              : (v === "selfIn" || v === "selfPlace");
          if (!valid) {
            return kind === "builtin_fn"
              ? `非法 ret_view 值 "${v}"（仅限 "selfIn" | "selfPlace" | "static"）`
              : `非法 ret_view 值 "${v}"（仅限 "selfIn" | "selfPlace"）`;
          }
        } else if (k === "drops") {
          if (v !== "T" && v !== "none") return `非法 drops 值 "${v}"（仅限 "T" | "none"）`;
        } else if (k === "disjoint_pair") {
          if (v !== "true") return `非法 disjoint_pair 值 "${v}"（仅限 "true"）`;
        } else {
          return `FnDecl 的 @builtin(${kind}) 不允许未知键 \`${k}\``;
        }
      }
    } else if (kind === "builtin_op") {
      const op = kvMap.get("op");
      if (!op || !BUILTIN_OP_NAMES.has(op)) {
        return `FnDecl 的 @builtin(builtin_op) 必须指定合法的 op = "index_place" | "index_mut_place" | "slice_range"`;
      }
      for (const [k, v] of kvMap) {
        if (k === "op") continue;
        const common = validateBuiltinCommonMeta(k, v);
        if (common !== undefined) { if (common !== null) return common; continue; }
        if (k === "elem_mode") {
          if (v !== "trifurcate" && v !== "value") return `非法 elem_mode 值 "${v}"（仅限 "trifurcate" | "value"）`;
        } else if (k === "ret_view") {
          const allowNone = op === "slice_range";
          if (v !== "selfIn" && v !== "selfPlace" && v !== "static" && !(allowNone && v === "none")) {
            return allowNone
              ? `非法 ret_view 值 "${v}"（仅限 "selfIn" | "selfPlace" | "static" | "none"）`
              : `非法 ret_view 值 "${v}"（仅限 "selfIn" | "selfPlace" | "static"）`;
          }
        } else if (k === "fault" || k === "utf8_boundary_fault") {
          if (v.length === 0) return `\`${k}\` 值不能为空`;
        } else if (k === "drops") {
          if (v !== "T" && v !== "none") return `非法 drops 值 "${v}"（仅限 "T" | "none"）`;
        } else if (k === "disjoint_pair") {
          if (v !== "true") return `非法 disjoint_pair 值 "${v}"（仅限 "true"）`;
        } else {
          return `FnDecl 的 @builtin(builtin_op) 不允许未知键 \`${k}\``;
        }
      }
    } else if (kind === "builtin_default") {
      for (const [k, v] of kvMap) {
        const common = validateBuiltinCommonMeta(k, v);
        if (common !== undefined) { if (common !== null) return common; continue; }
        return `FnDecl 的 @builtin(builtin_default) 不允许未知键 \`${k}\``;
      }
    } else {
      const q = kvMap.get("query");
      if (q !== "sizeof" && q !== "alignof" && q !== "typeid") {
        return `FnDecl 的 @builtin(type_query) 必须指定合法的 query = "sizeof" | "alignof" | "typeid"`;
      }
      for (const [k, v] of kvMap) {
        if (k === "query") continue;
        const common = validateBuiltinCommonMeta(k, v);
        if (common !== undefined) { if (common !== null) return common; continue; }
        return `FnDecl 的 @builtin(type_query) 不允许未知键 \`${k}\``;
      }
    }
    return null;
  }

  if (position === "TypeAliasDecl") {
    if (!BUILTIN_TYPE_ALIAS_KINDS.has(kind)) {
      return `TypeAliasDecl 不允许 @builtin(${kind}) 子类别`;
    }
    if (kind === "type_set") {
      for (const [k, v] of kvMap) {
        const common = validateBuiltinCommonMeta(k, v);
        if (common !== undefined) { if (common !== null) return common; continue; }
        return `TypeAliasDecl 的 @builtin(type_set) 不允许未知键 \`${k}\``;
      }
    } else {
      const t32 = kvMap.get("target_32");
      const t64 = kvMap.get("target_64");
      if ((t32 !== "i32" && t32 !== "u32") || (t64 !== "i64" && t64 !== "u64")) {
        return `TypeAliasDecl 的 @builtin(target_alias) 必须指定合法的 target_32 与 target_64`;
      }
      for (const [k, v] of kvMap) {
        if (k === "target_32" || k === "target_64") continue;
        const common = validateBuiltinCommonMeta(k, v);
        if (common !== undefined) { if (common !== null) return common; continue; }
        return `TypeAliasDecl 的 @builtin(target_alias) 不允许未知键 \`${k}\``;
      }
    }
    return null;
  }

  return `不支持在 ${position ?? "未知位置"} 上附着 @builtin`;
}

/**
 * 判断语句是否以块 `}` 自然终结（D466 用户决策 Q1=B，R14 §1.4）：
 * 块结尾语句在同一行后接下一条语句时允许省略 `;`；非块语句同一行相邻无 `;` 严报 E0105。
 */
function isBlockEndedStmt(stmt: Stmt): boolean {
  switch (stmt.kind) {
    case "GuardStmt":
    case "ForStmt":
    case "WhileStmt":
    case "MaskStmt":
    case "UncheckStmt":
    case "RcheckStmt":
      return true;
    case "ExprStmt":
      return stmt.expr.kind === "IfExpr" || stmt.expr.kind === "MatchExpr" || stmt.expr.kind === "SpinExpr";
    default:
      return false;
  }
}

export function parseTokens(
  tokens: readonly Token[],
  file: string,
  opts?: { readonly allowBuiltinAttr?: boolean },
): ParseResult {
  const parser = new Parser(tokens, getRegistry(), file, opts?.allowBuiltinAttr ?? false);
  const moduleFile = parser.parseModuleFile();
  return { file: moduleFile, diagnostics: parser.diagnostics };
}
