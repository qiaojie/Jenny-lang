// ============================================================================
// fn_contract —— 函数签名与霍尔契约特性（附录 A.3）
// fn 声明入口；FnHeader 解析本体在骨架基质（trait/impl 成员函数共用）。
// ============================================================================

import type { SyntaxFeature } from "../feature.ts";

export const feature: SyntaxFeature = {
  name: "fn_contract",
  tier: "mvp",
  covers: [
    "FnDecl", "FnHeader", "ParamList", "Param", "ParamMode", "VariadicParam",
    "ReturnSpec", "ErrorSpec", "MaskClause", "ContractClause", "DecreasesClause",
  ],
  declParser: {
    fn: (p, vis) => p.parseFnDecl(vis, false),
  },
  corpusDir: "tests/parser/corpus",
};
