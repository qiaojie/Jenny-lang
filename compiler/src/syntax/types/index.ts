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
  gate: [
    {
      nodeKind: "TypeCaret",
      production: "BaseType",
      reason: "`^T` / `weak ^T` 托管堆类型 deferred（随 next/03 GC 卷回归）",
      fixRecipe: "MVP 替代：`*T` 原生独占堆",
    },
    {
      nodeKind: "TypeDyn",
      production: "BaseType",
      reason: "`dyn T` trait 对象三态 deferred（随 next/01 卷回归）",
      fixRecipe: "MVP 替代：泛型静态分派 `fn f<T: Show>(x: T)`",
    },
    {
      nodeKind: "TypeStar",
      matches: (n) => (n as { arena: string | null }).arena !== null,
      production: "BaseType",
      reason: "`*in(arena)` 区域类型 deferred",
      fixRecipe: "MVP 替代：`*T` 原生独占堆",
    },
    {
      nodeKind: "TypeFn",
      matches: (n) => (n as { track: string | null }).track !== null,
      production: "BaseType",
      reason: "`*fn` / `^fn` 函数指针轨道类型 deferred（§6.3 三轨 ABI 未推演）",
      fixRecipe: "MVP 替代：泛型闭包参数（`fn f<F>(...)`, 形态随 core 卷）",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
