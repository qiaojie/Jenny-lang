import sys,subprocess,shutil,re
M='/tmp/acc_ref2/mut/compiler/'
muts={
 'W1_originSet_drop_erasing': ('src/verify/ownership/origin.ts', 'erasing: outerWalk?.erasing ?? null, via', 'erasing: null, via'),
 'W2_originSet_no_via_merge': ('src/verify/ownership/origin.ts', 'for (const t of via) outerWalk.via.add(t);', '/*mut*/'),
 'W3_tyOf_drop_typeEnv': ('src/verify/ownership/context.ts', 'return t !== undefined ? toCoreType(t, ctx.in.model.typeEnv) : null;', 'return t !== undefined ? toCoreType(t) : null;'),
 'W4_withCallReserve_no_frame': ('src/verify/ownership/freeze.ts', 'ctx.state.callReserve = { entries: [], parent: saved };', '/*mut*/'),
 'W5_expandAliasOf_empty': ('src/verify/ownership/context.ts', 'return (t) => expandSurfaceTypeAlias(t, aliases);', 'return (t) => expandSurfaceTypeAlias(t);'),
 'W6_build_typeEnv_empty_aliases': ('src/verify/borrow_cfg/build.ts', 'typeEnv: { typeAliases: bctx.typeAliases, declIdx: bctx.declIdx }', 'typeEnv: { typeAliases: new Map(), declIdx: bctx.declIdx }'),
 'W7_callApply_no_via_accum': ('src/verify/ownership/origin.ts', 'if (walk !== undefined && walk.via !== null) for (const t of viaContract) walk.via.add(t);', '/*mut*/'),
 'W8_erasedOrigin_drop_via': ('src/verify/ownership/origin.ts', 'erasing: e, via: walk?.via ?? null', 'erasing: e, via: null'),
}
name=sys.argv[1]; f,old,new=muts[name]
p=M+f; src=open(p).read()
assert src.count(old)==1,(name,src.count(old))
shutil.copy(p,'/tmp/acc_ref2/bak'); open(p,'w').write(src.replace(old,new))
try:
    r=subprocess.run(['node','tools/spec_corpus.ts'],cwd=M,capture_output=True,text=True,timeout=1200)
    out=r.stdout+r.stderr
    summ=[l for l in out.split('\n') if l.startswith('共 ')]
    fails=[l for l in out.split('\n') if '✗' in l or 'FAIL' in l][:4]
    print(name,'exit=',r.returncode,summ[-1] if summ else out[-300:])
    for l in fails: print('   ',l[:200])
finally:
    shutil.copy('/tmp/acc_ref2/bak',p)
