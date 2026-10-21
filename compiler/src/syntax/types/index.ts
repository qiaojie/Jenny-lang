// ============================================================================
// types —— 类型表达式特性（附录 A.4）
// 类型表达式解析是跨特性共享基质（每个声明特性都依赖），实现在骨架
// Parser.parseTypeExpr 一族；本特性登记 covers 并持有 A.4 语料归属。
// ============================================================================

import type { SyntaxFeature } from "../feature.ts";

export const feature: SyntaxFeature = {
  name: "types",
  tier: "mvp",
  covers: [
    "TypeParams", "TypeParam", "TraitBounds", "TypeExpr",
    "BaseType", "TypePath", "TypeList", "ScalarType",
  ],
  corpusDir: "tests/parser/corpus",
};
