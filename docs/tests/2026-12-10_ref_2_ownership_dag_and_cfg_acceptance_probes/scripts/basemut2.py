import sys,subprocess
exec(open('/tmp/acc_ref2/basemut.py').read().split("for name in sys.argv[1:]:")[0])
muts['BW8']=[('      this.erasing = e;\n      this.originOf(e, out);\n','      this.erasing = e;\n    const _ca = this.contractAccum; this.contractAccum = null;\n    this.originOf(e, out);\n    this.contractAccum = _ca;\n')]
probes=['H01_local.jn','H02_pkg/case.jn','H03_samename/case.jn','H04_pair/case.jn','H05_adv_erase_contract.jn']
def runall():
    return {p:subprocess.run(['node','src/jenny.ts','check','--ai-json','/tmp/acc_ref2/probes/'+p],cwd=M,capture_output=True,text=True).stdout for p in probes}
base=runall()
for name in sys.argv[1:]:
    p=M+F; s=open(p).read(); orig=s
    for old,new in muts[name]:
        assert s.count(old)==1,(name,old[:40]); s=s.replace(old,new)
    open(p,'w').write(s)
    try:
        o=runall(); r=subprocess.run(['node','tests/sema/run_tests.ts'],cwd=M,capture_output=True,text=True)
        print(name,'probe_diff=',[k for k in probes if o[k]!=base[k]],'run_tests=',r.returncode)
    finally: open(p,'w').write(orig)
