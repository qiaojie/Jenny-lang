import sys, subprocess, json
ROOT='/tmp/jenny_acc_c993_fSCm/compiler'
BASE='/tmp/jenny_orch_export_WPI4iO/compiler'
muts = json.load(open(sys.argv[1]))
for m in muts:
    f = ROOT + '/' + m['file']
    orig = open(f).read()
    if 'copy_base' in m:
        new = open(BASE + '/' + m['file']).read()
    else:
        if orig.count(m['old']) != 1:
            print(m['id'], 'PATTERN COUNT', orig.count(m['old'])); continue
        new = orig.replace(m['old'], m['new'])
    open(f,'w').write(new)
    try:
        for cmd in m['cmds']:
            r = subprocess.run(cmd, shell=True, cwd=ROOT, capture_output=True, text=True, timeout=1500)
            out = (r.stdout + r.stderr)
            lines = [l for l in out.splitlines() if any(k in l for k in ['FAIL','首个分叉','总计','Error','error'])]
            print(f"== {m['id']} :: {cmd} -> exit={r.returncode}")
            for l in lines[:6]: print('   ', l[:300])
    finally:
        open(f,'w').write(orig)
