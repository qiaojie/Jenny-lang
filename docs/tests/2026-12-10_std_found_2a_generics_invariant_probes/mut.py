import sys, shutil
muts = {
 "MA1": ("src/backend/c99/emit_stmt.ts", '  emitActiveFnStructInvariantCheck(ctx, "raise");\n', '  // MUT\n'),
 "MA2": ("src/backend/c99/emit_expr.ts", "      (t) => ctx.substType(t, undefined, undefined, undefined, undefined, false),\n    );\n    const resolvedHeadName", "      (t) => ctx.resolveType(t, false),\n    );\n    const resolvedHeadName"),
 "MA3": ("src/verify/decl_check/member_access.ts", '              (c.name === "default" && satisfiesTrait(dc, cand, "Default", dc.state.ctx.typeParams, dc.state.ctx.typeParamSets)),', '              false,'),
 "MA4": ("src/backend/js/gen.ts", "        if (isAbstractAssocProj(r)) {", "        if (false && isAbstractAssocProj(r)) {"),
 "MA5": ("src/backend/c99/context.ts", "const entryOnly = this.entryMode.entryOnly !== false;", "const entryOnly = this.entryMode.entryOnly === true;"),
}
name, action = sys.argv[1], sys.argv[2]
f, a, b = muts[name]
p = "/tmp/mut2a/compiler/" + f
if action == "apply":
    s = open(p).read()
    assert s.count(a) == 1, (name, s.count(a))
    open(p, "w").write(s.replace(a, b))
    if name == "MA5":
        p2 = "/tmp/mut2a/compiler/src/backend/c99/emit_stmt.ts"; s2 = open(p2).read()
        a2 = 'ctx.entryMode.kind === "tests" && ctx.entryMode.entryOnly !== false;'
        assert s2.count(a2) == 1
        open(p2, "w").write(s2.replace(a2, 'ctx.entryMode.kind === "tests" && ctx.entryMode.entryOnly === true;'))
    print("applied", name)
else:
    shutil.copy("/tmp/acc2a/compiler/" + f, p)
    if name == "MA5":
        shutil.copy("/tmp/acc2a/compiler/src/backend/c99/emit_stmt.ts", "/tmp/mut2a/compiler/src/backend/c99/emit_stmt.ts")
    print("restored", name)
