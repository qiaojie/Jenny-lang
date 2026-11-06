// ============================================================================
// 由 ebnf_sync 生成，禁止手改（generator: compiler/src/grammar/ebnf_sync.ts）
// 真值源：docs/design/specs/next/00_syntax_and_control_flow.md（sha256 前 12 位: daea7ac8bd1d）
// 重新生成：cd compiler && node src/jenny.ts grammar-sync
// 校验漂移：cd compiler && node src/jenny.ts grammar-check
// ============================================================================

import type { SyntaxFeature } from "./feature.ts";

import { feature as feature_async_syntax } from "./async_syntax/index.ts";
import { feature as feature_closures } from "./closures/index.ts";
import { feature as feature_control_flow } from "./control_flow/index.ts";
import { feature as feature_core_decl } from "./core_decl/index.ts";
import { feature as feature_core_stmt } from "./core_stmt/index.ts";
import { feature as feature_errors_propagation } from "./errors_propagation/index.ts";
import { feature as feature_expr_core } from "./expr_core/index.ts";
import { feature as feature_fn_contract } from "./fn_contract/index.ts";
import { feature as feature_new_expr } from "./new_expr/index.ts";
import { feature as feature_patterns } from "./patterns/index.ts";
import { feature as feature_pipeline } from "./pipeline/index.ts";
import { feature as feature_spin_meta } from "./spin_meta/index.ts";
import { feature as feature_types } from "./types/index.ts";

/** 特性总表（静态聚合，保留判别联合 + assertNever 穷尽锁） */
export const features: readonly SyntaxFeature[] = [
  feature_async_syntax,
  feature_closures,
  feature_control_flow,
  feature_core_decl,
  feature_core_stmt,
  feature_errors_propagation,
  feature_expr_core,
  feature_fn_contract,
  feature_new_expr,
  feature_patterns,
  feature_pipeline,
  feature_spin_meta,
  feature_types,
];

/** 按特性名索引（与语法表产生式名一一对应） */
export const featureByName: ReadonlyMap<string, SyntaxFeature> = new Map(
  features.map((f) => [f.name, f]),
);

/** 全部特性登记覆盖的产生式名并集（grammar-check 交叉校验用） */
export const coveredProductions: ReadonlySet<string> = new Set(
  features.flatMap((f) => f.covers),
);
