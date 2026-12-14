#!/usr/bin/env python3
# 验收线独立撤回变异（Batch 2 验收）：b2a_mutate.py <树根> <刀>；每刀一处替换，替换不上即报错退出
import sys
root, cut = sys.argv[1], sys.argv[2]
J = "compiler/runtime/jrt.ts"; G = "compiler/src/backend/js/gen.ts"; D = "compiler/src/verify/decl_check.ts"
CUTS = {
  # gateRoot 不再把经 guard 的字段写解析到 guard 的 at（NV-10a 应红）
  "Q1": [(J, "if (target.path.length > 0 && c.state === \"alive\" && isGuard(v)) return this.gateRoot(v.at);", "")],
  # 单元目标里存的是位置引用时也当作根（引用绑定被当成拥有者：引用形参出口误报？）
  "Q2": [(J, "if (target instanceof Cell) return target.state === \"alive\" && isLoc(target.value) ? null : target;", "if (target instanceof Cell) return target;")],
  # objectCellOf 不沿引用穿透（清单根是形参时计数记在形参槽上）
  "Q3": [(J, "if (c.state === \"alive\" && isLoc(v)) c = v.root ?? v.cell;\n      else break;", "break;")],
  # 两处 call 的 mut self 接收者不过关口
  "Q4": [(J, "        this.writeGate(place, \"write\", site); // `mut self` 方法改写接收者：根对象被围栏借用时拦在调用处（设计卡 §2.7.2）\n", "", 2)],
  # 运算符 mut self 分支不过关口
  "Q5": [(J, "if (opDef.self === \"mut\") this.writeGate(place, \"write\", site);", "")],
  # use 的右值临时移出不过关口
  "Q6": [(J, "      this.checkLoc(p, site);\n      this.writeGate(p, \"move\", site);\n      const v = p.cell.value;", "      this.checkLoc(p, site);\n      const v = p.cell.value;")],
  # tend 析构语句临时不过关口
  "Q7": [(J, "      if (c === undefined) break;\n      if (c.owned && c.state === \"alive\") {\n        this.writeGate(c, \"drop\", site);", "      if (c === undefined) break;\n      if (c.owned && c.state === \"alive\") {\n")],
  # dropCell（drop x）不过关口
  "Q8": [(J, "    if (c.owned) {\n      this.writeGate(c, \"drop\", site);\n      this.dropValue(c.value, site);", "    if (c.owned) {\n      this.dropValue(c.value, site);")],
  # D119：左值位置调用前缀不沿声明类型下钻
  "Q9": [(G, "let ty: TypeExpr | null = this.declTypes.get(t.base === \"self\" ? (this.lookup(\"self\") ?? \"\") : (this.lookup(t.base) ?? \"\")) ?? null;", "let ty: TypeExpr | null = null;")],
  # D121 ①：枚举钩子不防二次执行
  "Q10": [(J, "if (v.hooked === true) throw new Violation(\"DOUBLE_DROP\", `${v.t}.${v.v} 被重复析构`, site);", "")],
  # D137 ① 补洞（29794026）撤回：可空 error 不拆内层
  "Q11": [(D, "lt?.kind === \"TypeNullable\" && lt.inner.kind === \"TypeName\" && (idx.errors.has(nomName(lt.inner)) || nomName(lt.inner) === \"AnyError\") ? lt.inner : lt;", "lt;")],
  # 出口审计只抓计数增加（> 入口）——验收线的修法方向，看是否有格变红
  "Q12": [(J, "if (r.cell.rbc !== r.rbc0) {", "if (r.cell.rbc > r.rbc0) {")],
  "NONE": [],
}
for spec in CUTS[cut]:
  f, old, new = spec[0], spec[1], spec[2]
  n = spec[3] if len(spec) > 3 else 1
  p = f"{root}/{f}"; s = open(p, encoding="utf8").read()
  if s.count(old) != n: sys.exit(f"{cut}: {f} 命中 {s.count(old)} 处，期望 {n}")
  open(p, "w", encoding="utf8").write(s.replace(old, new))
print(f"{cut}: ok")
