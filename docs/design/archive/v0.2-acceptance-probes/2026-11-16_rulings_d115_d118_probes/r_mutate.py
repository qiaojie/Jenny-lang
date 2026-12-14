# 验收线撤回变异（T-20261115-rulings-d115-d116-d117-d118）：在导出副本上对单个刀位改回 / 削弱
import sys
root=sys.argv[1]; k=sys.argv[2]
C=root+'/compiler/src'
DH=C+'/core/drop_hook.ts'; G=C+'/backend/js/gen.ts'; DC=C+'/verify/decl_check.ts'; OC=C+'/verify/ownership_checker.ts'
J=root+'/compiler/runtime/jrt.ts'; BC=C+'/verify/borrow_cfg/build.ts'
def sub(path, old, new):
    s=open(path).read()
    assert s.count(old)==1, (k, old, s.count(old))
    open(path,'w').write(s.replace(old,new))
if k=='A1':   # 形状判定不看 own（只读 / mut self 也算钩子）
    sub(DH,'if (!p.isSelf || p.mode !== "own") return false;','if (!p.isSelf) return false;')
elif k=='A2': # 宿主不看（trait / impl Trait for X 里的 drop 也算钩子）
    sub(DH,'return host === "inherent" && hasDropHookShape(fn) ? "hook" : "illegal";','return hasDropHookShape(fn) ? "hook" : "illegal";')
elif k=='A3': # 后端钩子装配退回按名字
    sub(G,'const hook = (this.methods.get(sn)?.get("drop") ?? []).some((fi) => fi.viaDefault !== true && fi.implDecl !== undefined && isDropHook(fi.decl, hostOfImpl(fi.implDecl)));','const hook = (this.methods.get(sn)?.get("drop")?.length ?? 0) > 0;')
elif k=='A4': # 借用检查签名登记退回旧判据（只看名字 + 首参 own self）
    sub(BC,'if (isDropHook(fn, host)) pushBucket(tab.userDrop, owner, ms);','if (fn.name === "drop" && params[0]?.isSelf === true && params[0]?.mode === "own") pushBucket(tab.userDrop, owner, ms);')
elif k=='A5': # dropProviderFor 不再过滤非钩子同名成员
    sub(DC,'    if (!isDropHook(p.fn, hostOfImpl(p.entity.decl))) continue;\n','')
elif k=='A6': # decl_check impl 索引 customDrops 退回旧判据
    sub(DC,'if (isDropHook(m, hostOfImpl(d))) idx.customDrops.add(owner);','if (m.name === "drop" && m.params.length === 1 && m.params[0].isSelf && m.params[0].mode === "own") idx.customDrops.add(owner);')
elif k=='B1': # ownMoves 擦除位置退回保守
    sub(OC,'if (e.src?.coerce?.some((c) => c.kind === "RcheckGuard") === true) return true;','if (e.src?.coerce?.some((c) => c.kind === "RcheckGuard" || c.kind === "ToDyn" || c.kind === "ToHeapDyn") === true) return true;')
elif k=='B2': # originOf own 一律 Temp
    sub(OC,'this.erasedOrigin(e.inner, out, this.ownMoves(e.inner))','this.erasedOrigin(e.inner, out, true)')
elif k=='B3': # 运行期 dynOfOwn 一律 take
    sub(J,'if (isLoc(place) && this.storage(this.lread(place, site)) === "trivial") return this.dynOf(place, site, hint);','')
elif k=='C1': # D116 不降为后备
    sub(DC,'retN !== null && retN.kind !== "TypeNullable" ? expN.inner : null;','retN !== null && retN.kind !== "TypeNullable" && false ? expN.inner : null;')
elif k=='C2': # D116 降为后备但不补（去掉步骤 3′）
    sub(DC,'    if (retPat !== null && liftedWant !== null) {\n      for','    if (false) {\n      for')
elif k=='D1': # D117 不写 ty
    sub(DC,'    commitTy(e, w);\n  }','  }')
elif k=='E1': # 主柄校验失败退回内部断言
    sub(J,'if (h.own) throw new Violation("UAF", `主柄 ${h.idx}#${h.gen} 指向的对象已析构（主柄被复制后其中一份先析构）`, site);','if (h.own) this.assertion("FC-7");')
elif k=='NONE': pass
else: sys.exit("unknown "+k)
