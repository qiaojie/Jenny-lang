import { corpus, lower, coreLower, gen } from "./h.ts";
const files = [
  { name: "case.jni", text: "```jenny_decl\npub struct N { pub x: i64 }\npub trait Tr {\n  fn id(self) -> i64\n  fn d(self, g: gc N) -> i64 {\n    g.x = 4\n    return self.id()\n  }\n}\npub struct S { pub v: i64 }\nimpl Tr for S {\n  fn id(self) -> i64\n}\npub fn go(g: gc N) -> i64\n```\n" },
  { name: "case.jn", text: "impl Tr for S { fn id(self) -> i64 { return self.v } }\npub fn go(g: gc N) -> i64 { val s: S = S { v: 1 }\n  return s.d(g) }\n" },
];
const r = corpus.checkerVerdict({ id: "pair", corpus: "spec_corpus", files, knownGap: false });
console.log("verdict", r.verdict, r.codes.join(","));
if (r.verdict === "accepted") {
  const inputs = r.asts.map((ast: any) => ({ file: ast.span.file, ast }));
  const guardRe = /rt\.(gcEnterGuard|gcEnterMethodGuard|gcAssignWrite|gcIndexSet|gcAssignInPlace|gcCompoundAssign)\(([^;]*?)"([^"]+:\d+:\d+)"/g;
  const js = gen.generateJs(inputs, null, {}).code;
  const prog = lower.lowerModuleGc(lower.buildLowerGcInput(inputs.map((i: any) => coreLower.coreOf(i.ast))));
  console.log("gen", [...js.matchAll(guardRe)].map((m) => m[3]), "lower", prog.guardAuditReport.entries.map((e: any) => `${e.kind}@${e.site}/${e.fnName}`));
}
