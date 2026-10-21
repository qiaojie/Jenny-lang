// ============================================================================
// 由 ebnf_sync 生成，禁止手改（generator: compiler/src/grammar/ebnf_sync.ts）
// 真值源：docs/design/next/specs/00_syntax_and_control_flow.md（sha256 前 12 位: 96830cc0d95e）
// 重新生成：cd compiler && node src/jenny.ts grammar-sync
// 校验漂移：cd compiler && node src/jenny.ts grammar-check
// ============================================================================

import type { SyntaxFeature } from "./feature.ts";

// 当前 syntax/ 下无特性模块（C1.1 切片只建骨架）。
// 新增特性 = 建 syntax/<feature>/index.ts 并导出 `export const feature: SyntaxFeature`，
// 然后跑 `node src/jenny.ts grammar-sync` 重新生成本注册表，骨架 0 行改动。

/** 特性总表（静态聚合，保留判别联合 + assertNever 穷尽锁） */
export const features: readonly SyntaxFeature[] = [
];

/** 按特性名索引（与语法表产生式名一一对应） */
export const featureByName: ReadonlyMap<string, SyntaxFeature> = new Map(
  features.map((f) => [f.name, f]),
);
