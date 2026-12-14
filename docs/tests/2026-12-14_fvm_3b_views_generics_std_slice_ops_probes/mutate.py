import sys, shutil, subprocess, os
# 用法：SRC_FV=<待验树>/compiler/src/fv/ MUT_FV=<临时副本>/compiler/src/fv/ python3 mutate.py <V1..V9|none>
ACC=os.environ["SRC_FV"]
M=os.environ["MUT_FV"]
def reset():
    for f in os.listdir(ACC):
        shutil.copy(ACC+f, M+f)
def apply(fname, old, new, count=1):
    p=M+fname; s=open(p).read()
    assert s.count(old)==count, (fname, s.count(old), old[:60])
    s=s.replace(old,new); open(p,'w').write(s)
muts={}
muts["V1"]=lambda: apply("views.ts","  const newOff = addOffset(seq.off, startVal, ctx);","  const newOff = startVal;")
muts["V2"]=lambda: apply("views.ts","    if (a.root !== b.root) {","    if (false) {")
muts["V3"]=lambda: apply("vir_lower.ts","            written.set(st.elemsVar, { kind: \"array_storage\", elem: st.elem });\n          }\n        }\n      }\n    } else if","            void st;\n          }\n        }\n      }\n    } else if")
muts["V4"]=lambda: apply("views.ts","      right: countVal,\n      ty: isizeTy,\n      mathOnly: true,","      right: countVal,\n      ty: isizeTy,\n      mathOnly: false,")
muts["V5"]=lambda: apply("vir_call.ts","        havocTargets.push({ name: storage.elemsVar, ty: { kind: \"array_storage\", elem: storage.elem } });\n        havocSeen.add(storage.elemsVar);","        havocSeen.add(storage.elemsVar);")
def v6():
    p=M+"loop_cut.ts"; s=open(p).read()
    a=s.index("  // F1 修复（cs03）")
    b=s.index("  // 4. Step 3a (Cond)")
    block=s[a:b]
    s=s[:a]+s[b:]
    anchor="  cutStmts(spec.condStmts, ctx);\n  if (isTerminated(ctx.curBlock)) return;\n"
    assert s.count(anchor)==1
    s=s.replace(anchor, anchor+block)
    open(p,'w').write(s)
muts["V6"]=v6
muts["V7"]=lambda: apply("views.ts","  const absIdx = addOffset(seq.off, idxVal, ctx);\n  return emitSelectWithS6Range","  const absIdx = idxVal;\n  return emitSelectWithS6Range")
muts["V8"]=lambda: apply("views.ts","  const tailOff = addOffset(seq.off, midVal, ctx);","  const tailOff = midVal;")
muts["V9"]=lambda: apply("views.ts","  const absI = addOffset(seq.off, iVal, ctx);\n  const absJ = addOffset(seq.off, jVal, ctx);","  const absI = iVal;\n  const absJ = jVal;")
reset()
mid=sys.argv[1]
if mid!="none": muts[mid]()
