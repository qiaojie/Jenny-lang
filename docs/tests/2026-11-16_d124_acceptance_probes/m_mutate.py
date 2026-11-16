# 验收线撤回变异：对导出副本的 decl_check.ts / predicates.ts 动一刀
import sys, re
root, cut = sys.argv[1], sys.argv[2]
dc = f"{root}/compiler/src/verify/decl_check.ts"
pr = f"{root}/compiler/src/verify/predicates.ts"
def sub(path, a, b):
    s = open(path, encoding="utf-8").read()
    assert s.count(a) == 1, (cut, a)
    open(path, "w", encoding="utf-8").write(s.replace(a, b))
if cut == "M1":   # 去掉检查
    sub(dc, "        if (b !== null) {\n          const leaf", "        if (false && b !== null) {\n          const leaf")
elif cut == "M2": # 去掉字面量例外
    sub(dc, 'const litFill = e.init.value.kind === "LiteralExpr" && e.init.value.litKind === "string";', "const litFill = false;")
elif cut == "M3": # 去掉视图例外
    sub(dc, "trivialCopyBlame(pix, h.elem, true)", "trivialCopyBlame(pix, h.elem, false)")
elif cut == "M4": # 点名不下钻（只看顶层类型）
    sub(pr, "    const kids = depth < 32 ? blameChildren(ix, cur) : [];", "    const kids: NamedPart[] = [];")
elif cut == "M5": # new stack 也报（去掉 inNew 排除）
    sub(dc, '} else if (e.init.kind === "FillInit" && !inNew) {', '} else if (e.init.kind === "FillInit") {')
elif cut == "NONE":
    pass
else:
    raise SystemExit("unknown cut")
