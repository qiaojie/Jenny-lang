# 用法：mutate.py <导出副本根> <刀>；对 decl_check.ts / jrt.ts 动刀，找不到锚点即非零退出
import sys
root, cut = sys.argv[1], sys.argv[2]
dc = root + "/compiler/src/verify/decl_check.ts"
cuts = {
  # 实施方的三刀（复现）
  "a": (dc, 'if (t.kind !== "TypeNullable" && t.kind !== "TypeArray" && t.kind !== "TypeSlice" && t.kind !== "TypeTuple") return false;',
            'if (t.kind !== "TypeNullable") return false;'),
  "b": (dc, 'if (!(idx.structs.has(tname) || idx.enums.has(tname) || tname === "AnyError" || (ctx.typeParams.has(tname) && !hasUnresolvedTraitBound(tname)))) return false;',
            'if (!(FLOATS.has(tname) || idx.structs.has(tname) || idx.enums.has(tname) || tname === "AnyError" || (ctx.typeParams.has(tname) && !hasUnresolvedTraitBound(tname)))) return false;'),
  "c": (dc, 'if (t.kind !== "TypeNullable" && t.kind !== "TypeArray"', 'if (t.kind !== "TypeArray"'),
  # 验收线自己的刀
  "d_right": (dc, 'if (ltx !== null && !judge(ltx, true) && rtx !== null) judge(rtx, false);', 'if (ltx !== null) judge(ltx, true);'),
  "e_unres": (dc, '            if (mentionsUnresolved(t)) return false;\n', ''),
  "f_typeset": (dc, 'if (tname === "<opaque>" || tname === "Self" || typeSetOk(t)) return false;', 'if (tname === "<opaque>" || tname === "Self") return false;'),
  "g_nullop": (dc, 'const cmpOperands = cmpNeed !== null && e.left.kind !== "NullExpr" && e.right.kind !== "NullExpr";', 'const cmpOperands = cmpNeed !== null;'),
  "h_opfn": (dc, 'if (cmpOperands && opFn === null) {', 'if (cmpOperands) {'),
}
f, old, new = cuts[cut]
s = open(f).read()
if s.count(old) != 1: print("锚点数", s.count(old)); sys.exit(1)
open(f, "w").write(s.replace(old, new))
