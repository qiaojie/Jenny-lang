// ============================================================================
// SyntaxFeature —— 可插拔语法特性模块契约（手写文件，非生成物）
// 依据：docs/plan/archive/compiler_rearchitecture_plan.md §3.2
//
// 每个语法特性一个子目录 syntax/<feature>/index.ts，导出
//   export const feature: SyntaxFeature = { ... };
// 由 ebnf_sync 扫描聚合成 index.gen.ts 注册表（生成式注册表：
// 文件级动态、类型级静态，保留判别联合 + assertNever 穷尽锁）。
//
// C1.3：handler 签名由 unknown 占位收紧为真实类型（Token / Surface AST /
// Parser 上下文）。declParser / stmtParser 采用"首关键字 → handler"记录表
// 形态（§3.2"按首关键字分发"的落地）；covers 登记本特性覆盖的附录 A
// 产生式名，供 grammar-check 交叉校验（孤儿特性/未知产生式即报错）。
// desugar/typecheck/ownership/codegen 钩子签名在 C2.1 起保持 unknown：
// 脱糖由 hir/desugar.ts 集中完成，避免特性模块在 Core 种类未稳定时
// 与 hir/注册表互相引用。C2.2 的诊断不拆回这些钩子。
// ============================================================================

import type { Tier } from "../grammar/jenny_grammar.spec.ts";
import { OPERATOR_LEVELS } from "../grammar/jenny_grammar.spec.ts";
import { mergeSpans } from "../frontend/span.ts";
import type { Token } from "../frontend/lexer.ts";
import type { Expr, Stmt, TopDecl, Visibility, BinaryExpr } from "../frontend/surface_ast.ts";
import type { Parser } from "../frontend/rd_parser.ts";

// ---------------------------------------------------------------------------
// 词法 / 表达式钩子
// ---------------------------------------------------------------------------

/** 词法层贡献：新关键字 / 符号的 token 声明（C1.2 lexer 表驱动后的预留口） */
export interface TokenSpec {
  readonly kind: string;
  readonly literal?: string;
}

/** Pratt nud 钩子（前缀/原子位置）；注册键为 token.value，字面量/标识符用
 *  NUD_LITERAL / NUD_IDENT 哨兵键（定义在本契约模块以避免运行期循环依赖） */
export const NUD_LITERAL = "<literal>";
export const NUD_INTERP = "<interp>";
export const NUD_IDENT = "<ident>";
export type NudHandler = (p: Parser, tok: Token) => Expr;
/** Pratt led 钩子（中缀/后缀位置）；bp 由骨架按 §1.5 表查得后传入 */
export type LedHandler = (p: Parser, left: Expr, tok: Token, bp: number) => Expr;
export interface LedSpec {
  readonly fn: LedHandler;
  /** 显式优先级（缺省按 §1.5 表查 token.value；表外 token 如 `(`、`catch` 必填） */
  readonly bp?: number;
}

// ---------------------------------------------------------------------------
// 声明 / 语句钩子（首关键字分发）
// ---------------------------------------------------------------------------

export type DeclParseHandler = (p: Parser, vis: Visibility | null) => TopDecl;
export type StmtParseHandler = (p: Parser) => Stmt;

// ---------------------------------------------------------------------------
// 后续 Pass 钩子（脱糖走 hir/desugar.ts，诊断走 verify/，此处签名保持 unknown）
// ---------------------------------------------------------------------------

export type DesugarHandler = (node: Expr | Stmt | TopDecl) => unknown;
export type TypeCheckHandler = (node: Expr | Stmt | TopDecl, ctx: unknown) => unknown;
export type OwnershipHandler = (node: Expr | Stmt | TopDecl, ctx: unknown) => unknown;
export type CodegenHandler = (node: unknown, ctx: unknown) => unknown;

// ---------------------------------------------------------------------------
// deferred 门禁规则（C1.4 feature_gate 的数据源）
// ---------------------------------------------------------------------------

/**
 * 门禁规则：命中即报 E0109_DEFERRED_FEATURE_NOT_IN_MVP。
 * 规则声明在**拥有该构造的特性模块内**（新增 deferred 特性 = 新模块自带
 * gate 数据，feature_gate.ts 0 行改动）。`production` 必须是附录 A 产生式名
 * （tier 以语法表 FEATURE_TIERS 交叉校验）；整产生式 deferred（如 YieldStmt）
 * 省略 matches，产生式内子形态 deferred（如 AllocLiteral 的 `^` 轨道）用
 * matches 判别。
 */
export interface GateRule {
  readonly nodeKind: string; // Surface AST 节点 kind
  readonly matches?: (node: unknown) => boolean; // 缺省 = 该 kind 全部命中
  readonly production: string; // 附录 A 产生式名
  readonly reason: string; // 一句话原因（诊断正文）
  readonly fixRecipe: string; // MVP 替代写法 / deferred 状态说明
}

// ---------------------------------------------------------------------------
// 特性契约
// ---------------------------------------------------------------------------

export interface SyntaxFeature {
  readonly name: string; // 特性名（分节内聚，如 core_decl / control_flow）
  readonly tier: Tier; // 门禁标记（feature_gate 的数据源）
  readonly covers: readonly string[]; // 本特性覆盖的附录 A 产生式名（grammar-check 交叉校验）
  readonly tokens?: readonly TokenSpec[]; // 词法层贡献（新关键字/符号）
  readonly prattHooks?: {
    readonly nud?: Readonly<Record<string, NudHandler>>;
    readonly led?: Readonly<Record<string, LedSpec>>;
  };
  readonly declParser?: Readonly<Record<string, DeclParseHandler>>; // 顶层声明（按首关键字分发）
  readonly stmtParser?: Readonly<Record<string, StmtParseHandler>>; // 语句（按首关键字分发）
  readonly gate?: readonly GateRule[]; // deferred 门禁规则（feature_gate 数据源）
  readonly desugar?: DesugarHandler; // Surface → Core 映射
  readonly typecheck?: TypeCheckHandler; // sema 分支
  readonly ownership?: OwnershipHandler; // verify 分支
  readonly codegen?: CodegenHandler; // backend 分支
  readonly corpusDir?: string; // 正反例语料目录
}

// ---------------------------------------------------------------------------
// Pratt 辅助工厂（特性共用；数据源自 §1.5 生成表，非手写副本）
// ---------------------------------------------------------------------------

/** 查 §1.5 表得中缀/后缀 token 的结合强度：bp = (15 - level) * 10（level 1 最紧 = 140；跳过 level 2 一元前缀） */
export function tableBp(tokenValue: string): number | undefined {
  for (const lv of OPERATOR_LEVELS) {
    if (lv.level === 2) continue;
    if (lv.operators.some((o) => o.token === tokenValue)) return (15 - lv.level) * 10;
  }
  return undefined;
}

function tableAssoc(tokenValue: string): "left" | "right" | "none" {
  for (const lv of OPERATOR_LEVELS) {
    if (lv.level === 2) continue;
    if (lv.operators.some((o) => o.token === tokenValue)) return lv.associativity;
  }
  throw new Error(`tableAssoc：${tokenValue} 不在 §1.5 算符表`);
}

/**
 * 造标准二元中缀 led：左结合/无结合右操作数 minBp = bp+1（无结合级链式写法
 * 留给外层报错），右结合 = bp。供 expr_core 批量注册 §1.5 第 3~13 级中缀。
 */
export function binaryLed(op: string): LedSpec {
  const bp = tableBp(op);
  if (bp === undefined) throw new Error(`binaryLed：${op} 不在 §1.5 算符表`);
  const assoc = tableAssoc(op);
  return {
    bp,
    fn: (p, left, tok, bp0) => {
      p.next(); // 算符
      const right = p.parseExpr(assoc === "right" ? bp0 : bp0 + 1);
      const node: BinaryExpr = {
        kind: "BinaryExpr",
        op: tok.value,
        left,
        right,
        span: mergeSpans(left.span, right.span),
      };
      return node;
    },
  };
}
