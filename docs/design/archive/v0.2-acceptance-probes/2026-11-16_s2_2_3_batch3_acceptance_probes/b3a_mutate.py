#!/usr/bin/env python3
# 验收线独立撤回变异（Batch 3 验收）：b3a_mutate.py <树根> <刀>；每刀一处替换，替换不上即报错退出
import sys
root, cut = sys.argv[1], sys.argv[2]
J = "compiler/runtime/jrt.ts"; D = "compiler/src/verify/decl_check.ts"
CUTS = {
  # 写 guard（计数 -1）的表项不算“计数非 0”，照样析构
  "R1": [(J, "    t.pending.delete(idx);\n    const e = t.entries[idx]!;\n    if (e.borrow !== 0) {", "    t.pending.delete(idx);\n    const e = t.entries[idx]!;\n    if (e.borrow > 0) {")],
  # 工作集不收 Deferred 表项
  "R2": [(J, "if (e.state === \"Live\" || e.state === \"Deferred\") t.pending.add(i);", "if (e.state === \"Live\") t.pending.add(i);")],
  # Drained 后 == 不把全部弱柄视为相等（失效的弱柄按 {idx, gen} 比）
  "R3": [(J, "    const norm = (x: Value): HandleV | null => (isHandleV(x) && this.handleValid(x) ? x : null);", "    const norm = (x: Value): HandleV | null => (isHandleV(x) ? x : null);")],
  # D140：guard 记到由外向内第一个清单含该根的围栏（而不是由内向外）
  "R4": [(J, "    for (let i = this.scopes.length - 1; i >= 0; i--) {\n      const t = this.scopes[i]!.fence;", "    for (let i = 0; i < this.scopes.length; i++) {\n      const t = this.scopes[i]!.fence;")],
  # D141：clearStr 不过关口
  "R5": [(J, "    this.writeGate(target, \"write\", site); // 同 pushStr（台账 D141）\n", "")],
  # D142：T? 不满足 Hash
  "R6": [(D, "        if (traitName === \"Ord\") return false;\n        if (traitName === \"Hash\") {", "        if (traitName === \"Ord\") return false;\n        if (traitName === \"Hash\" && false) {")],
  # D142：有序比较只看左侧是否可空
  "R7": [(D, "(ltx?.kind === \"TypeNullable\" || rtx?.kind === \"TypeNullable\");", "(ltx?.kind === \"TypeNullable\");")],
  # D142：有序比较判可空前不展开别名
  "R8": [(D, "const ltx = lt === null ? null : (expandTypeAlias(lt) ?? lt);", "const ltx = lt;")],
  "NONE": [],
}
for f, old, new in CUTS[cut]:
  p = f"{root}/{f}"; s = open(p, encoding="utf8").read()
  if s.count(old) != 1: sys.exit(f"{cut}: {f} 命中 {s.count(old)} 处，期望 1")
  open(p, "w", encoding="utf8").write(s.replace(old, new))
print(f"{cut}: ok")
