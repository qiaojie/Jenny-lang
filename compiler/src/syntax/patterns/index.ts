// ============================================================================
// patterns —— 模式匹配特性（A.6 模式四产生式 + `is` 中缀）
// 模式解析本体在骨架基质（val 解构 / match 臂 / FieldPattern 共用）。
// ============================================================================

import { mergeSpans } from "../../frontend/span.ts";
import type { SyntaxFeature } from "../feature.ts";

export const feature: SyntaxFeature = {
  name: "patterns",
  tier: "mvp",
  covers: ["Pattern", "TuplePattern", "PatternList", "FieldPatternList", "FieldPattern"],
  prattHooks: {
    led: {
      // `x is Pattern`（§1.5 第 9 级，无结合；bp 由 §1.5 表查得）
      is: {
        fn: (p, left, tok) => {
          p.next();
          const pattern = p.parsePattern();
          return { kind: "IsTestExpr", target: left, pattern, span: mergeSpans(left.span, pattern.span) };
          void tok;
        },
      },
    },
  },
  corpusDir: "tests/parser/corpus",
};
