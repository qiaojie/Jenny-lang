#!/usr/bin/env python3
"""Revert-mutation harness for std.slice.sort (acceptance line, T-20261211-s0-slice-sort).

Usage: python3 -I run_mutations.py <worktree-root> [mutant-id ...]
Copies the worktree to a fresh /tmp directory (excluding .git and node_modules, keeping docs/),
links compiler/node_modules, applies each mutation to library/std/slice/sort.jn one at a time,
runs `std_test --stage accepting --no-c99` once per holdout file (the first pass also carries the
scale probe with --scale-budget 200000000), prints one JSON line per mutant, and restores the
original file between mutations. Never touches the source worktree.
"""
import json, os, shutil, subprocess, sys, tempfile

ROOT = os.path.abspath(sys.argv[1])
ONLY = set(sys.argv[2:])
PROBES = "docs/tests/2026-12-11_s0_slice_sort_acceptance_probes"
TARGET = "library/std/slice/sort.jn"
HOLDOUTS = ["a", "a2", "a3", "b", "b2", "b3", "d", "c"]


def fn_span(src, name):
    for head in (f"pub fn {name}<", f"fn {name}<"):
        a = src.find("\n" + head)
        if a >= 0:
            a += 1
            break
    else:
        raise AssertionError(name)
    b = src.find("\n}\n", a)
    return a, b + 3


def sub(src, name, old, new):
    a, b = fn_span(src, name)
    body = src[a:b]
    assert old in body, (name, old)
    return src[:a] + body.replace(old, new, 1) + src[b:]


MUTANTS = [
    ("M1", "stable merge lets the right run win ties (<= becomes <)",
     lambda s: sub(s, "merge_runs", "== Ordering.Greater", "!= Ordering.Less")),
    ("M2", "Introsort depth limit never reached (heapsort fallback removed)",
     lambda s: sub(s, "introsort_range", "if budget == 0 {", "if budget == -1000000000 {")),
    ("M3", "cycle permutation drops the closing order[cur] = cur",
     lambda s: sub(s, "sort_by", "      cur = source\n    }\n    order[cur] = cur\n", "      cur = source\n    }\n")),
    ("M4", "is_sorted rejects equal neighbours",
     lambda s: sub(s, "is_sorted", "== Ordering.Greater", "!= Ordering.Less")),
    ("M5", "sort_by_key compares in reverse direction",
     lambda s: sub(s, "sort_by_key", "key_fn(a).cmp(key_fn(b))", "key_fn(b).cmp(key_fn(a))")),
    ("M6", "insertion sort skips the last element of each small range",
     lambda s: sub(s, "insertion_sort_range", "while i < hi {", "while i < hi - 1 {")),
    ("M7", "heapsort sift_down follows the smaller child",
     lambda s: sub(s, "sift_down", "compare(s[lo + child], s[lo + child + 1]) == Ordering.Less",
                   "compare(s[lo + child], s[lo + child + 1]) == Ordering.Greater")),
    ("M8", "is_sorted_by_key never checks the last adjacent pair",
     lambda s: sub(s, "is_sorted_by_key", "while i < s.len() {", "while i < s.len() - 1 {")),
    ("M9", "sort_unstable_by_key compares in reverse direction",
     lambda s: sub(s, "sort_unstable_by_key", "key_fn(a).cmp(key_fn(b))", "key_fn(b).cmp(key_fn(a))")),
    ("M10", "stable sort returns early for length 2",
     lambda s: sub(s, "sort_by", "if n < 2 {", "if n < 3 {")),
    ("M11", "is_sorted_by ignores the first adjacent pair",
     lambda s: sub(s, "is_sorted_by", "var i: isize = 1", "var i: isize = 2")),
]


def run(dst, tmp, tag, holdout, scale):
    rep = os.path.join(tmp, f"{tag}.json")
    cmd = ["node", "tools/std_test.ts", "library/std/slice/sort", "--stage", "accepting", "--no-c99",
           "--holdout", f"{PROBES}/holdout_slice_sort_{holdout}.jni", "--report-out", rep]
    if scale:
        cmd += ["--scale-budget", "200000000", "--scale-probe", f"{PROBES}/scale_slice_sort.jni"]
    # 2026-12-11 claude-code 代改（用户授权）：死循环变异（如 M3）原先会卡满 3000s 后抛出未捕获的
    # TimeoutExpired、拖垮整个脚本；现改为 300s 超时并记为 timeout（视同变异被杀）。
    try:
        p = subprocess.run(cmd, cwd=dst, capture_output=True, text=True, timeout=300)
    except subprocess.TimeoutExpired:
        return None, "TIMEOUT"
    if not os.path.exists(rep):
        return None, (p.stdout + p.stderr)[-400:]
    r = json.load(open(rep))
    os.remove(rep)
    return r, None


def main():
    tmp = tempfile.mkdtemp(prefix="jenny_sort_mut_", dir="/tmp")
    dst = os.path.join(tmp, "wt")
    shutil.copytree(ROOT, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules"))
    os.symlink(os.path.realpath(os.path.join(ROOT, "compiler/node_modules")), os.path.join(dst, "compiler/node_modules"))
    path = os.path.join(dst, TARGET)
    orig = open(path).read()
    try:
        for mid, desc, fn in MUTANTS:
            if ONLY and mid not in ONLY:
                continue
            mutated = fn(orig)
            assert mutated != orig, mid
            open(path, "w").write(mutated)
            line = {"id": mid, "desc": desc, "ho_pass": 0, "ho_total": 0, "ho_failed": []}
            for i, h in enumerate(HOLDOUTS):
                r, err = run(dst, tmp, f"{mid}_{h}", h, i == 0)
                if r is None and err == "TIMEOUT":
                    line["ho_failed"].append(f"{h}:timeout")
                    line["killed_by_timeout"] = True
                    break  # 已判定被杀，其余留出文件同样会死循环，不再逐个等超时
                if r is None:
                    line.setdefault("errors", []).append(err)
                    continue
                c2 = r["c2_correctness"]
                if i == 0:
                    line["c1_errors"] = r["c1_static"].get("errors")
                    line["blueprint"] = f'{c2["blueprint_passed"]}/{c2["blueprint_total"]}'
                    groups = r["c5_profile"].get("scaling_groups") or []
                    line["alpha"] = {g["group"]: (g["alpha_step"], [p["kind"] for p in g["point_results"] if p["kind"] != "pass"])
                                     for g in groups if g["group"] != "control_quadratic_prefix"}
                line["ho_pass"] += c2["holdout_passed"]
                line["ho_total"] += c2["holdout_total"]
                line["ho_failed"] += [t["name"].split(" ")[0] + ":" + t["kind"] for t in c2["tests"]
                                      if t["source"] == "holdout" and t["kind"] != "pass"]
            print(json.dumps(line, ensure_ascii=False), flush=True)
            open(path, "w").write(orig)
    finally:
        open(path, "w").write(orig)
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
