#!/usr/bin/env python3
"""Revert-mutation harness for std.cmp (acceptance line, T-20261215-s1-1-cmp-mod).

Usage: python3 run_mutations.py <worktree-root>
Copies the worktree to a fresh /tmp directory (excluding .git and node_modules, keeping docs/),
links compiler/node_modules, applies each mutation to library/std/cmp/mod.jn one at a time,
runs `std_test --stage accepting --no-c99` with the holdout probe plus the H06 compile-time
parity probe (`jenny run ctfe_then_ordering.jn --fn h06_const_parity`), prints one JSON line per
mutant, and restores the original file between mutations. Never touches the source worktree.
"""
import json, os, shutil, subprocess, sys, tempfile

ROOT = os.path.abspath(sys.argv[1])
PROBES = "docs/tests/2026-12-15_s1_1_cmp_mod_acceptance_probes"
TARGET = "library/std/cmp/mod.jn"

def section(src, name):
    key = f"pub fn {name}<" if f"pub fn {name}<" in src else f"fn {name}("
    a = src.index(key)
    nxt = src.find("\npub ", a + 1)
    nxt2 = src.find("\nimpl", a + 1)
    cands = [x for x in (nxt, nxt2) if x != -1]
    b = (min(cands) + 1) if cands else len(src)
    return a, b

def rep_in(src, name, old, new):
    a, b = section(src, name)
    body = src[a:b]
    assert old in body, (name, old)
    return src[:a] + body.replace(old, new, 1) + src[b:]

def rep(old, new):
    def f(src):
        assert old in src, old
        return src.replace(old, new, 1)
    return f

MUTANTS = [
    ("M1", "min tie returns v2", lambda s: rep_in(s, "min", "v1.cmp(v2) == Ordering.Greater", "v1.cmp(v2) != Ordering.Less")),
    ("M2", "max tie returns v1", lambda s: rep_in(s, "max", "v1.cmp(v2) == Ordering.Greater", "v1.cmp(v2) != Ordering.Less")),
    ("M3", "Reverse.cmp forgets to invert", rep("return other.value.cmp(self.value)", "return self.value.cmp(other.value)")),
    ("M4", "min_by_key evaluates key_fn 4 times (same result)", lambda s: rep_in(s, "min_by_key",
        "val ord: Ordering = key_fn(v1).cmp(key_fn(v2))",
        "val ord: Ordering = then_ordering(key_fn(v1).cmp(key_fn(v2)), key_fn(v2).cmp(key_fn(v1)))")),
    ("M5", "max_by_key evaluates key_fn 4 times (same result)", lambda s: rep_in(s, "max_by_key",
        "val ord: Ordering = key_fn(v1).cmp(key_fn(v2))",
        "val ord: Ordering = then_ordering(key_fn(v1).cmp(key_fn(v2)), key_fn(v2).cmp(key_fn(v1)))")),
    ("M6", "then_with evaluates f eagerly", rep("""pub fn then_with(first: Ordering, f: fn() -> Ordering) -> Ordering {
  return match first {""", """pub fn then_with(first: Ordering, f: fn() -> Ordering) -> Ordering {
  val eager: Ordering = f()
  return match first {""")),
    ("M7", "then_ordering ignores second on Equal", lambda s: rep_in(s, "then_ordering", "Ordering.Equal -> second", "Ordering.Equal -> first")),
    ("M8", "then_ordering loses const", rep("pub const fn then_ordering", "pub fn then_ordering")),
    ("M9", "clamp returns min_val when v == min_val", lambda s: rep_in(s, "clamp", "v.cmp(min_val) == Ordering.Less", "v.cmp(min_val) != Ordering.Greater")),
    ("M10", "clamp returns max_val when v == max_val", lambda s: rep_in(s, "clamp", "v.cmp(max_val) == Ordering.Greater", "v.cmp(max_val) != Ordering.Less")),
    ("M11", "min_by calls compare(v2, v1) (same result for antisymmetric cmp)", lambda s: rep_in(s, "min_by",
        "compare(v1, v2) == Ordering.Greater", "compare(v2, v1) == Ordering.Less")),
    ("M12", "max_by tie returns v1", lambda s: rep_in(s, "max_by", "compare(v1, v2) == Ordering.Greater", "compare(v1, v2) != Ordering.Less")),
    ("M13", "Reverse.hash perturbed", rep("return self.value.hash()", "return self.value.hash() ^ 1")),
    ("M14", "min_by_key evaluates key(v2) before key(v1)", lambda s: rep_in(s, "min_by_key",
        "val ord: Ordering = key_fn(v1).cmp(key_fn(v2))",
        "val kb: K = key_fn(v2)\n  val ord: Ordering = key_fn(v1).cmp(kb)")),
    ("M15", "then_with returns Equal instead of calling f", lambda s: rep_in(s, "then_with", "Ordering.Equal -> f()", "Ordering.Equal -> Ordering.Equal")),
]

def main():
    tmp = tempfile.mkdtemp(prefix="jenny_cmp_mut_", dir="/tmp")
    dst = os.path.join(tmp, "wt")
    shutil.copytree(ROOT, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules"))
    os.symlink(os.path.realpath(os.path.join(ROOT, "compiler/node_modules")), os.path.join(dst, "compiler/node_modules"))
    path = os.path.join(dst, TARGET)
    orig = open(path).read()
    only = set(sys.argv[2:])
    try:
        for mid, desc, fn in MUTANTS:
            if only and mid not in only:
                continue
            mutated = fn(orig)
            assert mutated != orig, mid
            open(path, "w").write(mutated)
            rpt = os.path.join(tmp, f"{mid}.json")
            p = subprocess.run(["node", "tools/std_test.ts", "library/std/cmp/mod", "--stage", "accepting", "--no-c99",
                                "--holdout", f"{PROBES}/holdout_cmp_mod.jni", "--report-out", rpt],
                               cwd=dst, capture_output=True, text=True, timeout=900)
            line = {"id": mid, "desc": desc, "exit": p.returncode}
            if os.path.exists(rpt):
                r = json.load(open(rpt))
                c2 = r["c2_correctness"]
                line["c1_errors"] = r["c1_static"].get("errors")
                line["blueprint"] = f'{c2["blueprint_passed"]}/{c2["blueprint_total"]}'
                line["holdout"] = f'{c2["holdout_passed"]}/{c2["holdout_total"]}'
                line["failed"] = [t["name"][:3] if t["source"] == "holdout" else "bp:" + t["name"][:14] for t in c2["tests"] if t["kind"] != "pass"]
                line["gate_passed"] = r["gate_passed"]
                if not r["gate_passed"]:
                    line["first_failure"] = (r.get("gate_failures") or [""])[0][:160]
            else:
                line["stdout_tail"] = (p.stdout + p.stderr)[-400:]
            h = subprocess.run(["node", "compiler/src/jenny.ts", "run", f"{PROBES}/ctfe_then_ordering.jn", "--fn", "h06_const_parity"],
                               cwd=dst, capture_output=True, text=True, timeout=300)
            line["h06"] = "pass" if h.returncode == 0 else "FAIL:" + (h.stdout + h.stderr).strip().splitlines()[-1][:120]
            print(json.dumps(line, ensure_ascii=False), flush=True)
            open(path, "w").write(orig)
    finally:
        open(path, "w").write(orig)
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
