#!/usr/bin/env python3
"""Revert-mutation harness for std.slice.search (acceptance line, T-20261211-s0-slice-search).

Usage: python3 run_mutations.py <worktree-root>
Copies the worktree to a fresh /tmp directory (excluding .git and node_modules, keeping docs/),
links compiler/node_modules, applies each mutation to library/std/slice/search.jn one at a time,
runs `std_test --stage accepting --no-c99` with the holdout and scale probes, prints a summary,
and restores the original file between mutations. Never touches the source worktree.
"""
import json, os, shutil, subprocess, sys, tempfile

ROOT = os.path.abspath(sys.argv[1])
PROBES = "docs/tests/2026-12-11_s0_slice_search_acceptance_probes"
TARGET = "library/std/slice/search.jn"

BS_LINEAR = """pub fn binary_search<T: Ord>(s: []T, target: T) -> SearchResult {
  var i: isize = 0
  while i < s.len() {
    val ord: Ordering = s[i].cmp(target)
    match ord {
      Ordering.Less -> { i += 1 }
      Ordering.Equal -> { return SearchResult.Found(i) }
      Ordering.Greater -> { return SearchResult.NotFound(i) }
    }
  }
  return SearchResult.NotFound(i)
}
"""

def section(src, name):
    a = src.index(f"pub fn {name}<")
    b = src.index("\npub fn ", a + 1) + 1 if "\npub fn " in src[a + 1:] else len(src)
    return a, b

def replace_in_fn(src, name, old, new):
    a, b = section(src, name)
    body = src[a:b]
    assert old in body, (name, old)
    return src[:a] + body.replace(old, new, 1) + src[b:]

def m_rposition_forward(src):
    a, b = section(src, "rposition")
    new = """pub fn rposition<T: Eq>(s: []T, target: T) -> isize? {
  for i in 0..s.len() {
    if s[i] == target {
      return i
    }
  }
  return null
}

"""
    return src[:a] + new + src[b:]

def m_lower_as_upper(src):
    return replace_in_fn(src, "lower_bound", """      Ordering.Less -> { lo = mid + 1 }
      _ -> { hi = mid }""", """      Ordering.Greater -> { hi = mid }
      _ -> { lo = mid + 1 }""")

def m_bs_hi_off_by_one(src):
    return replace_in_fn(src, "binary_search", "var hi: isize = s.len()", "var hi: isize = s.len() - 1")

def m_bs_notfound_hi_shift(src):
    return replace_in_fn(src, "binary_search", "return SearchResult.NotFound(lo)", "if lo > 0 {\n    return SearchResult.NotFound(lo - 1)\n  }\n  return SearchResult.NotFound(lo)")

def m_pp_all_true_edge(src):
    return replace_in_fn(src, "partition_point", "var hi: isize = s.len()", "var hi: isize = s.len() - 1")

def m_is_found_always(src):
    return src.replace("SearchResult.NotFound(_) -> false", "SearchResult.NotFound(_) -> true", 1)

def m_clone_variant(src):
    return src.replace("SearchResult.NotFound(i) -> SearchResult.NotFound(i)", "SearchResult.NotFound(i) -> SearchResult.Found(i)", 1)

def m_bs_linear(src):
    a, b = section(src, "binary_search")
    return src[:a] + BS_LINEAR + "\n" + src[b:]

def m_by_key_reversed(src):
    return replace_in_fn(src, "binary_search_by_key", "key_fn(s[mid]).cmp(target_key)", "target_key.cmp(key_fn(s[mid]))")

def m_upper_equal_left(src):
    return replace_in_fn(src, "upper_bound", """      Ordering.Greater -> { hi = mid }
      _ -> { lo = mid + 1 }""", """      Ordering.Less -> { lo = mid + 1 }
      _ -> { hi = mid }""")

def m_rposition_by_skip_last(src):
    return replace_in_fn(src, "rposition_by", "var i: isize = s.len()", "var i: isize = s.len() - 1")

MUTANTS = [
    ("M1", "rposition scans forward (first match)", m_rposition_forward),
    ("M2", "lower_bound uses upper_bound comparison", m_lower_as_upper),
    ("M3", "binary_search hi = len - 1 (misses last element)", m_bs_hi_off_by_one),
    ("M4", "binary_search NotFound returns lo - 1", m_bs_notfound_hi_shift),
    ("M5", "partition_point hi = len - 1 (all-true edge)", m_pp_all_true_edge),
    ("M6", "SearchResult.is_found true for NotFound", m_is_found_always),
    ("M7", "SearchResult.clone turns NotFound into Found", m_clone_variant),
    ("M8", "binary_search degraded to O(N) linear scan", m_bs_linear),
    ("M9", "binary_search_by_key comparison reversed", m_by_key_reversed),
    ("M10", "upper_bound treats Equal as lower_bound", m_upper_equal_left),
    ("M11", "rposition_by skips the last element", m_rposition_by_skip_last),
]

def main():
    tmp = tempfile.mkdtemp(prefix="jenny_search_mut_", dir="/tmp")
    dst = os.path.join(tmp, "wt")
    shutil.copytree(ROOT, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules"))
    os.symlink(os.path.realpath(os.path.join(ROOT, "compiler/node_modules")), os.path.join(dst, "compiler/node_modules"))
    path = os.path.join(dst, TARGET)
    orig = open(path).read()
    rows = []
    try:
        for mid, desc, fn in MUTANTS:
            mutated = fn(orig)
            assert mutated != orig, mid
            open(path, "w").write(mutated)
            rep = os.path.join(tmp, f"{mid}.json")
            p = subprocess.run(["node", "tools/std_test.ts", "library/std/slice/search", "--stage", "accepting", "--no-c99",
                                "--holdout", f"{PROBES}/holdout_slice_search.jni",
                                "--scale-probe", f"{PROBES}/scale_slice_search.jni",
                                "--report-out", rep], cwd=dst, capture_output=True, text=True, timeout=900)
            line = {"id": mid, "desc": desc, "exit": p.returncode}
            if os.path.exists(rep):
                r = json.load(open(rep))
                c2 = r["c2_correctness"]
                line["c1_errors"] = r["c1_static"].get("errors")
                line["blueprint"] = f'{c2["blueprint_passed"]}/{c2["blueprint_total"]}'
                line["holdout"] = f'{c2["holdout_passed"]}/{c2["holdout_total"]}'
                line["failed"] = [t["name"][:3] if t["source"] == "holdout" else "bp:" + t["name"][:12] for t in c2["tests"] if t["kind"] != "pass"]
                line["gate_passed"] = r["gate_passed"]
                groups = r["c5_profile"].get("scaling_groups") or []
                line["alpha"] = {g["group"]: g["alpha_step"] for g in groups if g["group"] != "control_linear_position"}
            else:
                line["stdout_tail"] = (p.stdout + p.stderr)[-600:]
            print(json.dumps(line, ensure_ascii=False), flush=True)
            rows.append(line)
            open(path, "w").write(orig)
    finally:
        open(path, "w").write(orig)
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
