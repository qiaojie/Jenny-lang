import sys,subprocess,shutil,importlib.util
spec=importlib.util.spec_from_file_location('m','/tmp/acc_ref2/mut.py')
src=open('/tmp/acc_ref2/mut.py').read(); muts_src=src.split("name=sys.argv[1]")[0]
ns={}; exec(muts_src.replace("import sys,subprocess,shutil,re",""),ns); muts=ns['muts']; M=ns['M']
probes=['H01_local.jn','H02_pkg/case.jn','H03_samename/case.jn','H04_pair/case.jn','H05_adv_erase_contract.jn']
def runall():
    outs={}
    for p in probes:
        r=subprocess.run(['node','src/jenny.ts','check','--ai-json','/tmp/acc_ref2/probes/'+p],cwd=M,capture_output=True,text=True)
        outs[p]=r.stdout
    return outs
base=runall()
for name in sys.argv[1:]:
    f,old,new=muts[name]; p=M+f; s=open(p).read(); shutil.copy(p,'/tmp/acc_ref2/bak'); open(p,'w').write(s.replace(old,new))
    try:
        o=runall(); d=[k for k in probes if o[k]!=base[k]]
        extra=[]
        for t in ['tests/sema/run_tests.ts','tests/sema/type_tests.ts']:
            r=subprocess.run(['node',t],cwd=M,capture_output=True,text=True,timeout=1200); extra.append(f"{t.split('/')[-1]}={r.returncode}")
        print(name,'probe_diff=',d,extra)
    finally: shutil.copy('/tmp/acc_ref2/bak',p)
