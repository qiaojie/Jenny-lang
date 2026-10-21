// ============================================================================
// SyntaxFeature —— 可插拔语法特性模块契约（手写文件，非生成物）
// 依据：docs/plan/compiler_rearchitecture_plan.md §3.2
//
// 每个语法特性一个子目录 syntax/<feature>/index.ts，导出
//   export const feature: SyntaxFeature = { ... };
// 由 ebnf_sync 扫描聚合成 index.gen.ts 注册表（生成式注册表：
// 文件级动态、类型级静态，保留判别联合 + assertNever 穷尽锁）。
//
// C1.1 阶段说明：handler 签名涉及的 Token / Surface AST / Core AST 类型
// 在 C1.2 / C1.3 / C2 切片才落地，现阶段以 unknown 占位保持接口形状与
// 计划 §3.2 一致；对应切片落地时逐字段收紧为具体类型。
// ============================================================================

import type { Tier } from "../grammar/jenny_grammar.spec.ts";

/** 词法层贡献：新关键字 / 符号的 token 声明（C1.2 lexer 收紧为具体定义） */
export interface TokenSpec {
  readonly kind: string;
  readonly literal?: string;
}

/** Pratt nud 钩子（前缀/字面量位置），key 为 token kind */
export type NudHandler = (ctx: unknown) => unknown;
/** Pratt led 钩子（中缀/后缀位置），key 为 token kind */
export type LedHandler = (ctx: unknown) => unknown;
/** 顶层声明解析（按首关键字分发） */
export type DeclParseHandler = (ctx: unknown) => unknown;
/** 语句解析 */
export type StmtParseHandler = (ctx: unknown) => unknown;
/** Surface → Core 脱糖映射 */
export type DesugarHandler = (node: unknown) => unknown;
/** sema 分支 */
export type TypeCheckHandler = (node: unknown, ctx: unknown) => unknown;
/** verify / ownership 分支 */
export type OwnershipHandler = (node: unknown, ctx: unknown) => unknown;
/** backend 分支 */
export type CodegenHandler = (node: unknown, ctx: unknown) => unknown;

export interface SyntaxFeature {
  readonly name: string; // 与语法表条目（EBNF 产生式名）一一对应
  readonly tier: Tier; // 门禁标记（feature_gate 的数据源）
  readonly tokens?: readonly TokenSpec[]; // 词法层贡献（新关键字/符号）
  readonly prattHooks?: {
    // 表达式层：Pratt nud/led 钩子
    readonly nud?: Readonly<Record<string, NudHandler>>;
    readonly led?: Readonly<Record<string, LedHandler>>;
  };
  readonly declParser?: DeclParseHandler; // 顶层声明解析（按首关键字分发）
  readonly stmtParser?: StmtParseHandler; // 语句解析
  readonly desugar?: DesugarHandler; // Surface → Core 映射
  readonly typecheck?: TypeCheckHandler; // sema 分支
  readonly ownership?: OwnershipHandler; // verify 分支
  readonly codegen?: CodegenHandler; // backend 分支
  readonly corpusDir?: string; // 正反例语料目录
}
