import sys, subprocess, shutil, json
ROOT='/tmp/jenny_acc_c993_fSCm/compiler'
muts = json.load(open(sys.argv[1]))
for m in muts:
    f = ROOT + '/' + m['file']
    orig = open(f).read()
    if orig.count(m['old']) != 1:
        print(m['id'], 'PATTERN COUNT', orig.count(m['old'])); continue
    open(f,'w').write(orig.replace(m['old'], m['new']))
    try:
        for cmd in m['cmds']:
            r = subprocess.run(cmd, shell=True, cwd=ROOT, capture_output=True, text=True, timeout=1500)
            out = (r.stdout + r.stderr)
            lines = [l for l in out.splitlines() if any(k in l for k in m.get('grep',['FAIL','fail','首个分叉','失败','总计','通过']))]
            print(f"== {m['id']} :: {cmd} -> exit={r.returncode}")
            for l in lines[:m.get('n',8)]: print('   ', l[:300])
    finally:
        open(f,'w').write(orig)
