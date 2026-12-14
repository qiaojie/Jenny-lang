#!/usr/bin/env python3
"""P-27 影响面的文本补扫：围栏解析失败的片段与正文散文里的写法，AST 统计看不到，这里按文本找。
用法：python3 docs/tests/2026-11-11_nullable_slice_probes/ns_grep.py [目录...]（默认：编译器测试、源码、工具、运行时，library、benchmarks、docs）
只做定位，逐处的原意由人读上下文判定（提案 §2.2）。"""
import re, sys, os
NAME = r"[A-Za-z_][\w.]*(?:<[^<>\n]*>)?"
PATS = {
    "sliceBare":  re.compile(r"\[\]" + NAME + r"\?(?![?.])"),
    "arrayBare":  re.compile(r"\[[A-Za-z0-9_+ ]+\]" + NAME + r"\?(?![?.])"),
    "sliceWhole": re.compile(r"\(\[\][^()\n]*\)\?"),
    "arrayWhole": re.compile(r"\(\[[A-Za-z0-9_+ ]+\][^()\n]*\)\?"),
    "newSyntax":  re.compile(r"\[[A-Za-z0-9_+ ]*\]\?\s*[A-Za-z_(\[]"),
}
roots = sys.argv[1:] or ["compiler/tests", "compiler/src", "compiler/tools", "compiler/runtime", "library", "benchmarks", "docs"]
for root in roots:
    for d, ds, fs in os.walk(root):
        ds[:] = [x for x in ds if x not in ("node_modules", "archive")]
        for f in sorted(fs):
            if not f.endswith((".jn", ".jni", ".md", ".ts", ".py")): continue
            p = os.path.join(d, f)
            # 本提案自己的文件（提案、交接、任务日志、探针目录）不计
            if any(k in p for k in ("2026-11-11_nullable_slice_probes", "nullable_slice_syntax_proposal", "T-20261111-nullable-slice-syntax-proposal")): continue
            for i, line in enumerate(open(p, encoding="utf-8", errors="replace"), 1):
                for k, rx in PATS.items():
                    for m in rx.finditer(line):
                        print(f"{k}\t{p}:{i}\t{m.group(0)}")
