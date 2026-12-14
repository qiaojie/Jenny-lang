# 验收撤回变异脚本（本文件含 A18–A20；A1–A17 的替换对见验收报告 §4 表）
# 用法：python3 mutations_a18_a20.py <临时副本 compiler 目录> <原 lower 目录/>
import subprocess, shutil, sys, os
import sys
base=sys.argv[1]  # 临时副本 compiler 目录（勿在验收 worktree 里跑）
src=sys.argv[2]  # 未变异 lower/ 源目录（以 / 结尾）
muts=[
 ('A18 nullable_narrow能力', 'gc_guards.ts', """          "nullable_narrow",
          printExpr(narrow.expr, 0, ""),
          narrow.peeled.gcTy,
          ["KA", "KB_Read"],""", """          "nullable_narrow",
          printExpr(narrow.expr, 0, ""),
          narrow.peeled.gcTy,
          ["KA"],"""),
 ('A19 match_pat_borrow能力', 'gc_guards.ts', """            "match_pat_borrow",
            printExpr(target, 0, ""),
            peeled.gcTy,
            ["KA", "KB_Read"],""", """            "match_pat_borrow",
            printExpr(target, 0, ""),
            peeled.gcTy,
            ["KA"],"""),
 ('A20 closure_capture只读能力', 'gc_guards.ts', """                  : ["KA", "KB_Read"];
                emitGuard(""", """                  : ["KA"];
                emitGuard("""),
]
for name,f,old,new in muts:
    p=base+'/src/backend/lower/'+f
    shutil.copy(src+f,p)
    s=open(p).read()
    if s.count(old)!=1:
        print(name,'PATTERN COUNT',s.count(old)); continue
    open(p,'w').write(s.replace(old,new))
    r=subprocess.run(['node','tests/lower/gc_lower_tests.ts'],cwd=base,capture_output=True,text=True,timeout=600)
    out=r.stdout+r.stderr
    summ=[l for l in out.splitlines() if 'gc_lower_tests' in l and '通过' in l]
    fails=[l for l in out.splitlines() if l.startswith('not ok')]
    print(f'{name}: exit={r.returncode} {summ[-1] if summ else ""} | {fails[0][:110] if fails else "无失败"}')
    shutil.copy(src+f,p)
