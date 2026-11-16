import sys,re
root=sys.argv[1]; k=sys.argv[2]
J=root+'/compiler/runtime/jrt.ts'; G=root+'/compiler/src/backend/js/gen.ts'
def sub(path, old, new, count=1):
    s=open(path).read()
    assert s.count(old)>=1, (k, old)
    s=s.replace(old,new,count); open(path,'w').write(s)
if k=='M1':
    sub(J,"""      if (e.borrow <= 0) this.assertion(`读 guard 解锁时计数为 ${e.borrow}`);
      e.borrow--;""","")
    sub(J,"""      if (e.borrow !== -1) this.assertion(`写 guard 解锁时计数为 ${e.borrow}（应为 -1）`);
      e.borrow = 0;""","")
elif k=='M2': sub(J,"    if (e.borrow !== 0) {\n      // 有存活 guard","    if (false) {\n      // 有存活 guard")
elif k=='M3': sub(J,'e.state === "Live" && e.gen === h.gen && e.typeId','e.state === "Live" && e.typeId')
elif k=='M4': sub(J,'if (mut ? ent.borrow !== 0 : ent.borrow === -1)','if (mut ? false : ent.borrow === -1)')
elif k=='M5': sub(J,'if (e.borrow === 0 && e.state === "Deferred") this.finishHandleDestroy(e, g.idx, site);','')
elif k=='M6': sub(G,'return this.tmp(`rt.tmp(rt.unwrap(${r}, ${stSeg}), ${stSeg})`);','return this.tmp(`rt.unwrap(${r}, ${stSeg})`);')
elif k=='M7': sub(J,'  private normalizeWeakSlot(recv: Value): void {\n','  private normalizeWeakSlot(recv: Value): void {\n    return;\n')
elif k=='M8':
    sub(J,'e.gen === h.gen && e.typeId === h.tid','e.gen === h.gen')
    sub(J,'if (e !== null && e.typeId !== h.tid) {','if (false) {')
elif k=='M9': sub(J,'if (e.gen >= this.genCap) {','if (false) {')
