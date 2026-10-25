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
    "BaseType", "RefCtor", "ArenaArgs", "SharedArgs", "SharedMode",
    "TypePath", "PathHead", "PathSeg", "TypeArgList", "TypeArg", "TypeList", "ScalarType", "FnTypeParam",
  ],
  gate: [
    {
      nodeKind: "TypeRef",
      // 内层 dyn 由 TypeDyn 规则统一报（每构造一条门禁，与旧 *dyn / ^dyn 同数）
      matches: (n) => {
        const r = n as { ctor: string; inner: { kind: string } };
        return r.ctor !== "heap" && r.inner.kind !== "TypeDyn";
      },
      production: "RefCtor",
      reason: "`gc` / `raw` / `arena` / `handle` / `borrow` / `shared` 存储/引用构造器 deferred（随 next/02–06 卷回归）",
      fixRecipe: "MVP 替代：`heap T` 原生独占堆",
    },
    {
      nodeKind: "TypeRef",
      matches: (n) => {
        const r = n as { ctor: string; inner: { kind: string } };
        return r.ctor === "heap" && r.inner.kind === "TypeFn";
      },
      production: "BaseType",
      reason: "`heap fn` 函数指针轨道类型 deferred（§6.3 三轨 ABI 未推演）",
      fixRecipe: "MVP 替代：泛型闭包参数（`fn f<F>(...)`, 形态随 core 卷）",
    },
    {
      nodeKind: "TypeDyn",
      production: "BaseType",
      reason: "`dyn T` trait 对象 deferred（随 next/01 卷回归）",
      fixRecipe: "MVP 替代：泛型静态分派 `fn f<T: Show>(x: T)`",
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
