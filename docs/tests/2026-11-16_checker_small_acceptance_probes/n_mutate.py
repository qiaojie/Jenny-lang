# 验收线撤回变异（检查器小单）：对导出副本的 decl_check.ts 动一刀
import sys
root, cut = sys.argv[1], sys.argv[2]
dc = f"{root}/compiler/src/verify/decl_check.ts"
def sub(a, b):
    s = open(dc, encoding="utf-8").read()
    assert s.count(a) == 1, (cut, a)
    open(dc, "w", encoding="utf-8").write(s.replace(a, b))
C = {
 "N1": ('if ((e.op === "==" || e.op === "!=") && e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr" && lt !== null && opFn === null) {',
        'if (false && (e.op === "==" || e.op === "!=") && e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr" && lt !== null && opFn === null) {'),
 "N2": ('const bare = p.kind === "PatternBinding"', 'const bare = false && p.kind === "PatternBinding"'),
 "N3": ('const emptyRec = p.kind === "PatternVariant"', 'const emptyRec = false && p.kind === "PatternVariant"'),
 "N4": ('&& !(depth === 0 && matchArmTop);', ';'),
 "N5": ('if (cs === undefined || cs.size === 0) return [[sn, ""]];', 'return [[sn, ""]];'),
 "N6": ('if (literalCompatCo({ kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, fam) === null) return null;', ''),
 "N7": ('const litFill = fv !== null && fv.kind === "TypeName" && nomName(fv) === "literal";',
        'const litFill = e.init.value.kind === "LiteralExpr" && e.init.value.litKind === "string";'),
}
if cut != "NONE":
    sub(*C[cut])
