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
    "TypeParams", "GenericParam", "ConstGenericParam", "PackGenericParam", "TypeParam", "TypeParamConstraint", "TraitBounds", "TypeUnionBound", "TypeExpr",
    "BaseType", "RefCtor", "SharedArgs", "SharedMode",
    "TypePath", "PathHead", "PathSeg", "TypeArgList", "TypeArg", "ConstArgExpr", "TypeList", "ScalarType", "FnTypeParam",
  ],
  gate: [
    {
      nodeKind: "TypeRef",
      // S1.3：`heap T` / `heap dyn` / `heap fn` 已放开；S2.2-1：`handle` / `handle(own)` / `borrow` / `borrow(mut)` 放开；
      // S2.3-1a/1b：`arena` 构造器已全部放开；S2.4-1（2026-11-28）：`gc` 族构造器（`gc T` / `gc? T` / `gc(weak) T` / `gc dyn` / `gc fn`）全族放开；
      // FFI-1（2026-12-11）：`raw` / `raw(mut)` / `raw?` / `raw(mut)?` 全族放开
      matches: (n) => {
        const ref = n as { ctor: string };
        return ref.ctor !== "heap" && ref.ctor !== "handle" && ref.ctor !== "borrow" && ref.ctor !== "arena" && ref.ctor !== "gc" && ref.ctor !== "raw";
      },
      production: "RefCtor",
      reason: "`shared` 存储/引用构造器 deferred（随 C01 回归）",
      fixRecipe: "MVP 替代：`heap T` 原生独占堆；托管堆写 `gc T`；句柄写 `handle(own) T` / `handle T`；Arena 写 `arena T`；原生外来地址写 `raw T` / `raw(mut) T`",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
