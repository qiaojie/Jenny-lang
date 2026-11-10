import sys
d,m=sys.argv[1],sys.argv[2]
def rep(path,old,new):
    p=f"{d}/{path}"; s=open(p).read(); n=s.count(old)
    assert n==1, f"{m}: {path}: expected 1 got {n}"
    open(p,"w").write(s.replace(old,new))
K=', declKey: d.target.declKey, declSegs: d.target.declSegs'
if m=="MA": rep("src/verify/decl_check.ts","span: d.target.span"+K+" } as TypeExpr);\n      const ownerName","span: d.target.span } as TypeExpr);\n      const ownerName")
elif m=="MB": rep("src/verify/borrow_cfg/build.ts","span: d.target.span"+K+" } as TypeExpr);\n  return coreType","span: d.target.span } as TypeExpr);\n  return coreType")
elif m=="MC": rep("src/backend/js/gen.ts","segArgs: d.target.segArgs"+K+" } as TypeExpr);\n    const tpSet","segArgs: d.target.segArgs } as TypeExpr);\n    const tpSet")
elif m=="MD": rep("src/verify/decl_check.ts","const isExternalType = (t: TypeName): boolean =>\n","const isExternalType = (t: TypeName): boolean => true ||\n")
elif m=="ME":
    rep("src/verify/decl_check.ts","span: d.target.span"+K+" } as TypeExpr);\n      const ownerName","span: d.target.span } as TypeExpr);\n      const ownerName")
    rep("src/verify/decl_check.ts","const isExternalType = (t: TypeName): boolean =>\n","const isExternalType = (t: TypeName): boolean => true ||\n")
elif m=="MF": rep("src/verify/decl_check.ts","t.path.length === 1 || (t.declKey !== undefined && t.declSegs === t.path.length) ?","t.path.length === 1 ?")
elif m=="MG": rep("src/verify/decl_check.ts","} else if (idx.structs.has(tname) || idx.enums.has(tname)) {","} else if (idx.structs.has(tname) || idx.onlyEnums.has(tname)) {")
elif m=="MH": rep("src/backend/js/run.ts","const f = ld.fns[`@${decl.span.file}:${decl.span.startLine}:${decl.span.startCol}`] ?? ld.fns[decl.name];","const f = ld.fns[decl.name];")
elif m=="MI": rep("src/verify/decl_check.ts","||\n    // 名字解析已经报过未声明的名字（E0347）：没有身份的类型名就是那个未声明的名字，程序本来就被拒绝，不再叠报 E0348\n    (t.declKey === undefined && priorDiags.some((d) => d.code.startsWith(\"E0347\")));",";")
else: raise SystemExit("unknown "+m)
