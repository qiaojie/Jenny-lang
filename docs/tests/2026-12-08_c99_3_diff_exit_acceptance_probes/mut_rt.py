import sys, subprocess, json
ROOT='/tmp/jenny_acc_c993_fSCm'
muts=json.load(open(sys.argv[1]))
for m in muts:
    f=ROOT+'/'+m['file']; o=open(f).read()
    if o.count(m['old'])!=1: print(m['id'],'PATTERN',o.count(m['old'])); continue
    open(f,'w').write(o.replace(m['old'],m['new']))
    try:
        for c in m['cmds']:
            r=subprocess.run(c,shell=True,cwd=ROOT+'/compiler',capture_output=True,text=True,timeout=1800)
            print('==',m['id'],'::',c,'-> exit',r.returncode)
            for l in (r.stdout+r.stderr).splitlines():
                if any(k in l for k in ['总计','FAIL']): print('   ',l[:260])
    finally:
        open(f,'w').write(o)
