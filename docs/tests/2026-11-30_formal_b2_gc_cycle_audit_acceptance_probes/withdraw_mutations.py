# B2 验收撤回变异脚本（claude-acceptance，2026-11-30，T-20261130-formal-b2-gc-cycle-audit）
# 用法：在 git archive 导出的 formal/ 副本里先跑一次 lake build，再
#   B2_FORMAL=<副本>/formal python3 withdraw_mutations.py V1 V2 V3 V4 V5 V6
# 复核轮（返工 04af848f 后）追加 V7–V9：针对向量构造器、判定函数与审计器变体单一真值。
# 每刀只改 GcCycleAudit.lean 一处、只重建 JennyCore.GcCycleAudit，结束后恢复原文。严禁在仓库原位运行。
import subprocess, sys, shutil, re, time
import os
ROOT=os.environ.get('B2_FORMAL','/tmp/b2acc/formal')
F=ROOT+'/JennyCore/GcCycleAudit.lean'
orig=open(F).read()
muts={
 'V1':( ".deferred => cfg.traceDeferredHandles", ".deferred => false"),
 'V2':( "def boxDirectToGcB (s : HeapState) (cfg : TraceCfg) (host : UltimateHost) (o : GcId) : Bool :=\n  cfg.penetrateBoxes &&",
        "def boxDirectToGcB (s : HeapState) (cfg : TraceCfg) (host : UltimateHost) (o : GcId) : Bool :=\n  cfg.penetrateBoxes && (match host with | .gcObj _ => false | _ => true) &&"),
 'V3':( "  | .dropThenUnroot => runScopeVars .dropThenUnroot s plan",
        "  | .dropThenUnroot => runScopeVars .bulkUnrootThenDrop (bulkUnrootPlan s plan) plan"),
 'V4':( "      Step s (.drainHandleGcEdge h c)\n        (decRc { s with handles := s.handles.set h { hs with gcEdges := rest } } c)",
        "      Step s (.drainHandleGcEdge h c)\n        ({ s with handles := s.handles.set h { hs with gcEdges := rest } })"),
 'V5':( "      let s0 := match order with\n        | .unrootBeforeDrop => unrootComp s cid\n        | _ => s",
        "      let s0 := match order with\n        | .unrootBeforeDrop => unrootComp s cid\n        | _ => unrootComp s cid"),
 'V6':( "  !(List.range s.gcObjs.length).any (fun o => isHeldByStackB s o && W o)",
        "  true || !(List.range s.gcObjs.length).any (fun o => isHeldByStackB s o && W o)"),
 'V7':( "      if isLiveGcB s o then\n        match addEdgeToLoc s loc o with\n        | some s1 => some (incRc s1 o)",
        "      if isLiveGcB s o then\n        match addEdgeToLoc s loc o with\n        | some s1 => some s1"),
 'V8':( "  if !allBalanced then \"AUDIT_IMBALANCE_DETECTED\"\n  else if !allMarkedReachable then \"OVERMARK_MASKED_CYCLE\"",
        "  if !allMarkedReachable then \"OVERMARK_MASKED_CYCLE\"\n  else if !allBalanced then \"AUDIT_IMBALANCE_DETECTED\""),
 'V9':( "  | .omitDeferredHandles => computeMarkSet spec.state .noDeferred",
        "  | .omitDeferredHandles => computeMarkSet spec.state .full"),
}
for k in sys.argv[1:]:
    a,b=muts[k]
    assert orig.count(a)==1,(k,orig.count(a))
    open(F,'w').write(orig.replace(a,b))
    t=time.time()
    p=subprocess.run(['lake','build','JennyCore.GcCycleAudit'],cwd=ROOT,capture_output=True,text=True)
    out=p.stdout+p.stderr
    errs=re.findall(r'error: [^\n]*GcCycleAudit.lean:(\d+):\d+: ([^\n]*)',out)
    print(f'== {k} exit={p.returncode} errors={len(errs)} {time.time()-t:.0f}s')
    for ln,msg in errs[:8]:
        # find enclosing decl
        lines=orig.split('\n')
        i=int(ln)-1
        while i>0 and not re.match(r'(private )?(theorem|def) ',lines[i]): i-=1
        print('  L',ln,lines[i][:90],'|',msg[:100])
    open(F,'w').write(orig)
