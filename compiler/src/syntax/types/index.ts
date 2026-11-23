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
    "TypeParams", "GenericParam", "ConstGenericParam", "TypeParam", "TypeParamConstraint", "TraitBounds", "TypeUnionBound", "TypeExpr",
    "BaseType", "RefCtor", "ArenaArgs", "SharedArgs", "SharedMode",
    "TypePath", "PathHead", "PathSeg", "TypeArgList", "TypeArg", "ConstArgExpr", "TypeList", "ScalarType", "FnTypeParam",
  ],
  gate: [
    {
      nodeKind: "TypeRef",
      // S1.3：`heap T` / `heap dyn` / `heap fn` 已放开；S2.2-1：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 放开；
      // S2.3-1a（2026-11-23）：无品牌 `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 放开；
      // 带品牌 `arena('a) ...` 仍维持 E0109 门禁（归 1b）
      matches: (n) => {
        const ref = n as { ctor: string; brand: string | null };
        if (ref.ctor === "arena") return ref.brand !== null;
        return ref.ctor !== "heap" && ref.ctor !== "handle" && ref.ctor !== "borrow";
      },
      production: "RefCtor",
      reason: "`gc` / `raw` / `arena` / `shared` 存储/引用构造器 deferred（随 next/02–04、06 卷回归）",
      fixRecipe: "MVP 替代：`heap T` 原生独占堆；句柄写 `handle(own) T` / `handle T`",
    },
    {
      nodeKind: "TypeBrand",
      production: "TypeArg",
      reason: "Arena 品牌实参 `'a` deferred（随 next/04 卷回归）",
      fixRecipe: "MVP 无 Arena：去掉品牌实参",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
