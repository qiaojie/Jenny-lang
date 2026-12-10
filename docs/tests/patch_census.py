#!/usr/bin/env python3
# 补丁指标普查（2026-11-06，claude-acceptance）。实施线、验收线都能跑；只读，不改代码。
# 用法：python3 docs/tests/patch_census.py <compiler 目录> [<对照 compiler 目录>]
#   给两个目录时输出逐项增减（后者是基准，前者是本次）。
# 指标是“补丁形态”的旁证，不是判决：每项增加都要在修复表“修法性质”一栏里说明理由。
#   S  按语法形状分派：出现 IfExpr / MatchExpr / CatchExpr / GroupExpr / PipeExpr / `op === "??"` 的行
#   F  其中分派散落在多少个不同函数里（同一种形状被几个函数各自处理）
#   T  旁注表：以 AST 节点为键的 Map / WeakMap / Set
#   R  带验收轮次或复验修复标记的注释行（R<数字>、复验、验收 B<数字>、验收修复）；“设计卡 R3”（设计卡条款号）与 P20-R1（提案子项）这类带前缀的引用不计（2026-11-25）；
#      “设计卡”后用顿号 / 逗号 / 括号 / 波浪号 / 斜杠 / 节号接出的条款号列表整段不计（设计卡 §5.1、R3；设计卡（R1、R2）；设计卡 R1～R5；设计卡 §4.1 R1/R2），
#      列表在分号、冒号或其他文字处结束，其后的编号照计（2026-11-28）；
#      v0.2 规范卷代号不计：两位补零的 R01–R09、后接“§”的 R<数字>（R08 §3.1、R10 §2）、区间右端（R01–R17 的 R17）
#      （2026-12-09，T-20261209-v0-2-friction；此前 R02 / R03 卷号注释被误计为轮次标记）
#   W  对表达式种类做 switch 的遍历入口数（switch (x.kind)）
#   K  类上的可变成员字段（private x = … / private x: … = …），常见于跨调用传信息的侧信道状态
#   G  读语法糖标记的行：`.grouped`、`.pipe`（S4 起括号、管道去糖后留在 Core 上的痕迹；S4 验收补，S 项看不到它们）
import os, re, sys

FILES = ["verify/decl_check.ts", "verify/ownership_checker.ts", "backend/js/gen.ts",
         "hir/desugar.ts", "verify/borrow_cfg/build.ts", "core/lower.ts",   # S4：desugar 迁为 borrow_cfg/build，去糖集中在 core/lower
         "verify/effect_inferencer.ts", "verify/bounds_prover.ts",
         "resolve/resolver.ts", "sema/type_id.ts", "sema/types.ts",
         "verify/borrow_cfg/types.ts",   # S5e：sema/types.ts 删除推导后迁到这里（旧路径留着，对照基准仍按它统计）
         "../runtime/jrt.ts"]   # jrt 在 compiler/runtime/ 下，不在 src/ 里（2026-11-06 S3 验收时补上）
# 按目录动态扫描的子模块目录（排除 *.gen.ts，与 FILES 去重合并，防止后续新增子文件漏扫）
DYNAMIC_DIRS = [
    "verify/decl_check",   # 2026-11-19 decl_check 拆分（T-20261119-decl-check-split-impl 第 1 段，设计卡 §5.1、R3）
    "backend/c99",         # 2026-12-09 Ref-0 补齐 C99 后端源码监控
    "backend/lower",       # 2026-12-09 Ref-0 动态覆盖既有 4 文件 + abi/cleanup/layout/mono 及未来子模块
    "verify/gc",           # 2026-12-09 Ref-0 补齐 GC 验证子模块监控
    "verify/arena",        # 2026-12-09 Ref-0 补齐 Arena 验证子模块监控
    "verify/ownership",    # 2026-12-10 Ref-2 覆盖拆出的 7 个所有权检查 DAG 子模块
]
SHAPE = re.compile(r'"(IfExpr|MatchExpr|CatchExpr|GroupExpr|PipeExpr)"|op === "\?\?"|"branch"|"coalesce"')
TABLE = re.compile(r'new (Weak)?(Map|Set)<\s*(Core|Bc)?(Expr|Stmt|CoreExpr|ModuleFile|Node)\b')   # S4：旧 Core 的 CoreExpr 改名 BcExpr
# 设计卡条款号引用：匹配 ROUND 之前整段换成“设计卡”。节号后允许空格接条款号（§4.1 R1）；闭括号后须紧接列表标点才继续
CLAUSE = r'(?:§\s*[0-9]+(?:\.[0-9]+)*(?:\s*R[0-9]+(?:-[A-Z][0-9]+)?)?|(?:R|FC-?)[0-9]+(?:-[A-Z]?[0-9]+)?|[0-9]+(?:\.[0-9]+)*)(?![0-9A-Za-z_])'
LISTSEP = r'(?:\s*(?:[）)]\s*)?[、，,～~/–]\s*(?:[（(]\s*)?|\s*[（(]\s*)'
DESIGN_REF = re.compile(r'设计卡\s*(?:[（(]\s*)?' + CLAUSE + r'(?:' + LISTSEP + CLAUSE + r')*')
RTAG = r'(?<![-–~～\w])(?!R0[1-9]\b)R[0-9]+(-[A-Z][0-9]+)?\b(?!\s*§)'
ROUND = re.compile(r'//.*(' + RTAG + r'|复验|验收 ?B[0-9]|验收修复)|/\*.*(' + RTAG + r'|复验)')
SWITCH = re.compile(r'switch \(\s*[a-zA-Z_.]+\.kind\s*\)')
SUGAR = re.compile(r'\.(grouped|pipe)\b')
FIELD = re.compile(r'^\s+private\s+(?!readonly)[A-Za-z_]\w*\s*(:[^=(]*)?=')
FUNC = re.compile(r'^\s*(?:private |public |static |export )*(?:function\s+([A-Za-z_]\w*)|(?:const|let)\s+([A-Za-z_]\w*)\s*=\s*(?:\(|function)|([A-Za-z_]\w*)\s*\([^)]*\)\s*(?::[^{]*)?\{\s*$)')

def dynamic_dir_files(root):
    # 动态扫描 DYNAMIC_DIRS 下全部非生成 .ts 文件（排除 *.gen.ts），新旧树对照时“合计”行直接对单文件与文件组求和
    out = []
    for sub in DYNAMIC_DIRS:
        d = os.path.join(root, "src", *sub.split("/"))
        if not os.path.isdir(d):
            continue
        for f in sorted(os.listdir(d)):
            if f.endswith(".ts") and not f.endswith(".gen.ts"):
                out.append(f"{sub}/{f}")
    return out

def census(root):
    out = {}
    for rel in dict.fromkeys(FILES + dynamic_dir_files(root)):
        p = os.path.join(root, "src", rel)
        if not os.path.exists(p):
            continue
        s = t = r = w = k = g = 0
        fns = set(); cur = "<顶层>"
        for line in open(p, encoding="utf-8"):
            m = FUNC.match(line)
            if m:
                cur = next(g for g in m.groups() if g)
            if SHAPE.search(line):
                s += 1; fns.add(cur)
            if TABLE.search(line): t += 1
            if ROUND.search(DESIGN_REF.sub("设计卡", line)): r += 1
            if SWITCH.search(line): w += 1
            if FIELD.match(line): k += 1
            if SUGAR.search(line): g += 1
        out[rel] = dict(S=s, F=len(fns), T=t, R=r, W=w, K=k, G=g)
    return out

def show(cur, base=None):
    keys = ["S", "F", "T", "R", "W", "K", "G"]
    print("| 文件 | " + " | ".join(keys) + " |")
    print("| :-- | " + " | ".join("--:" for _ in keys) + " |")
    tot = {k: 0 for k in keys}; tb = {k: 0 for k in keys}
    for rel in sorted(set(cur) | set(base or {})):
        c = cur.get(rel, {k: 0 for k in keys}); b = (base or {}).get(rel, {k: 0 for k in keys})
        cells = []
        for k in keys:
            tot[k] += c[k]; tb[k] += b[k]
            d = c[k] - b[k]
            cells.append(f"{c[k]}" + (f"（{d:+d}）" if base is not None and d != 0 else ""))
        print(f"| `{rel}` | " + " | ".join(cells) + " |")
    print("| **合计** | " + " | ".join(f"{tot[k]}" + (f"（{tot[k]-tb[k]:+d}）" if base is not None and tot[k] != tb[k] else "") for k in keys) + " |")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__ or "用法：patch_census.py <compiler 目录> [<对照 compiler 目录>]"); sys.exit(2)
    cur = census(sys.argv[1])
    base = census(sys.argv[2]) if len(sys.argv) > 2 else None
    show(cur, base)
