import sys,subprocess,shutil
M='/tmp/acc_ref2/basemut/compiler/'
F='src/verify/ownership_checker.ts'
muts={
 'BW1': [('    this.contractAccum = new Set<string>();\n    this.originOf(e, out);\n', '    this.contractAccum = new Set<string>();\n    const _se = this.erasing; this.erasing = null;\n    this.originOf(e, out);\n    this.erasing = _se;\n')],
 'BW2': [('    if (saved !== null) for (const t of via) saved.add(t);\n', '\n')],
 'BW3': [('import { expandSurfaceTypeAlias, toCoreType } from "../verify/borrow_cfg/build.ts";','import { expandSurfaceTypeAlias, toCoreType, resetBorrowCfgState } from "../verify/borrow_cfg/build.ts";'),
         ('  const checker = new Checker(model, externalImpls);\n','  resetBorrowCfgState();\n  const checker = new Checker(model, externalImpls);\n')],
}
for name in sys.argv[1:]:
    p=M+F; s=open(p).read(); orig=s
    for old,new in muts[name]:
        assert s.count(old)==1,(name,old[:40]); s=s.replace(old,new)
    open(p,'w').write(s)
    try:
        r=subprocess.run(['node','tools/spec_corpus.ts'],cwd=M,capture_output=True,text=True,timeout=1200)
        summ=[l for l in (r.stdout+r.stderr).split('\n') if l.startswith('共 ')]
        print(name,'exit=',r.returncode,summ[-1] if summ else (r.stdout+r.stderr)[-300:])
    finally: open(p,'w').write(orig)
