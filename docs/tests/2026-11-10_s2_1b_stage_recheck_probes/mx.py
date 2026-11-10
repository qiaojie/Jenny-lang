import sys
d,m=sys.argv[1],sys.argv[2]
def rep(path,old,new):
    p=f"{d}/{path}"; s=open(p).read(); n=s.count(old)
    assert n==1, f"{m}: {path}: expected 1 got {n}"
    open(p,"w").write(s.replace(old,new))
if m=="MV": rep("src/verify/ownership_checker.ts","const bad = [...org].filter((t) => !this.legalRet.has(this.tokRootForm(t)));","const bad = [...org].filter((t) => t !== \"unknown\" && !this.legalRet.has(this.tokRootForm(t)));")
elif m=="MT": rep("src/verify/decl_check.ts","if (wl !== null && al !== null) { if (wl !== al) return null; }\n          else if (want.len !== act.len) return null;","if (wl !== null && al !== null) { }\n          else if (want.len !== act.len) return null;")
elif m=="MR": rep("src/verify/decl_check.ts","if (!(some && nul)) diag(E0337, `match 未穷尽：缺少 ${!some ? \"some(…)\" : \"null\"}","if (false) diag(E0337, `match 未穷尽：缺少 ${!some ? \"some(…)\" : \"null\"}")
elif m=="MU": rep("src/verify/decl_check.ts","  const reportUnprovable = (want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void => {\n","  const reportUnprovable = (want: TypeExpr | null, e: Expr, env: ReadonlyMap<string, TypeExpr>, where: string): void => {\n    if (where !== \"\") return;\n")
else: raise SystemExit("unknown")
