import subprocess, shutil, sys
import sys
base=sys.argv[1]  # 临时副本 compiler 目录
src=sys.argv[2]  # 未变异 lower/ 目录（以 / 结尾）
muts=[
 ('B1 守卫侧不展开默认方法', 'gc_guards.ts', 'if (m.kind !== "FnDecl" || m.body === null || overridden.has(m.name)) continue;\n            const s0', 'if (true) continue;\n            const s0'),
 ('B2 计划侧忽略覆写', 'gc_roots.ts', 'if (m.kind !== "FnDecl" || m.body === null || overridden.has(m.name)) continue;\n            const hook', 'if (m.kind !== "FnDecl" || m.body === null) continue;\n            const hook'),
 ('B3 计划侧不替换 trait 实参', 'gc_roots.ts', '''      const t0 = traitTps.length > 0 && traitArgs.length > 0
        ? substTypeParamsStatic(ty, traitTps, traitArgs)
        : ty;''', '''      const t0 = ty;'''),
 ('B4 守卫条目丢 ownerImpl', 'gc_guards.ts', '''        ...extra,
        ...(ownerImpl !== undefined ? { ownerImpl } : {}),''', '''        ...extra,'''),
 ('B5 闭包环境不按 impl 隔离', 'gc_typeinfo.ts', '''    if (ownerImpl !== null) {
      const implMap = defaultMethodClosureEnvTypeIdx.get(ownerImpl);
      const existingImpl = implMap?.get(closure);
      if (existingImpl !== undefined) return existingImpl;
    } else {''', '''    if (ownerImpl !== null) {
      const ex0 = closureEnvTypeIdx.get(closure);
      if (ex0 !== undefined) { let im = defaultMethodClosureEnvTypeIdx.get(ownerImpl); if (im === undefined) { im = new Map(); defaultMethodClosureEnvTypeIdx.set(ownerImpl, im); } im.set(closure, ex0); return ex0; }
    } else {'''),
 ('B6 handle(own) drop 传递撤回', 'gc_roots.ts', 'return r.ctor === "heap" || (r.ctor === "handle" && r.params.includes("own"))', 'return r.ctor === "heap"'),
 ('B7 viaDefault 方法表登记撤回', 'index.ts', 'if (m.kind !== "FnDecl" || m.body === null || overridden.has(m.name)) continue;\n        let tbl', 'if (true) continue;\n        let tbl'),
 ('B8 守卫侧不替换 trait 实参(ctx)', 'gc_guards.ts', '''      ...(traitTps !== undefined && traitTps.length > 0 ? { traitTps, traitArgs } : {}),
      fnTypeParamNames,''', '''      fnTypeParamNames,'''),
 ('B9 默认方法 KA 槽取全局 byFn', 'gc_roots.ts', '''        ? (input.guardSites.byDefaultMethod.get(ownerImpl)?.get(planKey) ?? [])''', '''        ? []'''),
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
    print(f'{name}: exit={r.returncode} {summ[-1] if summ else ""} | {fails[0][:90] if fails else "无失败"}')
    shutil.copy(src+f,p)
