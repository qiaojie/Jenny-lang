#!/usr/bin/env python3
"""P-26 v2：逐行写 fx/app/app.jn 并跑 jenny check，输出 编号<TAB>退出码<TAB>诊断码与首条报文。
用法：python3 run_rows.py <编译器目录> [行编号前缀...]；不改 fx 以外的文件，跑完把 app.jn 还原成空模块。"""
import os, re, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
cc = os.path.abspath(sys.argv[1]); only = sys.argv[2:]
HEAD = "module app\nimport lib.a\nimport lib.pa\nimport lib.ps\nimport app.sib\n"
rows, cur = [], None
for line in open(os.path.join(here, "rows.txt"), encoding="utf-8"):
    if line.startswith("### "):
        rid, desc = [x.strip() for x in line[4:].split("|", 1)]
        cur = [rid, desc, []]; rows.append(cur)
    elif cur is not None and not line.startswith("#"):
        cur[2].append(line.rstrip("\n"))
app = os.path.join(here, "fx", "app", "app.jn")
for rid, desc, body in rows:
    if only and not any(rid.startswith(o) for o in only): continue
    text = "\n".join(body).strip()
    if text.startswith("@self "):
        target = os.path.join(here, "fx", "app", text[6:].strip())
    else:
        open(app, "w").write(HEAD + text + "\n"); target = app
    p = subprocess.run(["node", "src/jenny.ts", "check", target], cwd=cc, capture_output=True, text=True)
    out = p.stdout + p.stderr
    diags = re.findall(r"\[([EW]\d{4}_[A-Z_]+)\]\s*([^\n]*)", out)
    shown = "；".join(f"{c} {m[:70]}" for c, m in diags[:3]) if diags else ("零诊断" if p.returncode == 0 else out.strip().splitlines()[-1][:120])
    print(f"{rid}\t{p.returncode}\t{shown}")
open(app, "w").write("module app\n")
