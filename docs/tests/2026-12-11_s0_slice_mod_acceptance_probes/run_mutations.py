#!/usr/bin/env python3
"""Revert-mutation run for library/std/slice/mod.jn (acceptance line, T-20261211-s0-slice-mod).

Usage: python3 run_mutations.py <worktree>
Copies the worktree to /tmp (without .git and node_modules, linking compiler/node_modules), applies one
mutation at a time to library/std/slice/mod.jn, runs `jenny test` (jrt) on the blueprint and on the four
holdout files, restores the file, and deletes the copy at the end. A mutation is killed when any holdout
test fails or the program no longer checks.
"""
import os, re, shutil, subprocess, sys, tempfile

MUTATIONS = [
    ("M1", "strip_prefix forwards to strip_suffix", "return strip_prefix(self, prefix)", "return strip_suffix(self, prefix)"),
    ("M2", "rotate_left forwards to rotate_right", "    rotate_left(self, mid)", "    rotate_right(self, mid)"),
    ("M3", "lower_bound forwards to upper_bound", "return lower_bound(self, target)", "return upper_bound(self, target)"),
    ("M4", "sort forwards to sort_unstable", "    sort(self)\n", "    sort_unstable(self)\n"),
    ("M5", "chunks_mut forwards a widened chunk size", "chunks_mut(self, chunk_size, f)", "chunks_mut(self, chunk_size + 1, f)"),
    ("M6", "position forwards to rposition", "return position(self, target)", "return rposition(self, target)"),
    ("M7", "first forwards to last", "return first(self)", "return last(self)"),
    ("M8", "sort_by forwards to sort_unstable_by", "    sort_by(self, compare)", "    sort_unstable_by(self, compare)"),
    ("M9", "sort_by_key forwards to sort_unstable_by_key", "    sort_by_key(self, key_fn)", "    sort_unstable_by_key(self, key_fn)"),
    ("M10", "starts_with forwards to ends_with", "return starts_with(self, prefix)", "return ends_with(self, prefix)"),
    ("M11", "rposition_by forwards to position_by", "return rposition_by(self, pred)", "return position_by(self, pred)"),
    ("M12", "dedup_by_in_place skipped (returns len)", "return dedup_by_in_place(self, same)", "return self.len()"),
    ("M13", "reverse becomes a no-op", "    reverse(self)\n", "    return\n"),
    ("M14", "copy_from_slice becomes a no-op", "    copy_from_slice(self, src)\n", "    return\n"),
    ("M15", "split_first_mut loses its element (null)", "return split_first_mut(self)", "return null"),
]

HOLDOUTS = ["holdout_slice_mod_a.jni", "holdout_slice_mod_b.jni", "holdout_slice_mod_c.jni", "holdout_slice_mod_d.jni"]

def run(cmd, cwd):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=600)
    return p.returncode, p.stdout + p.stderr

def summary(out):
    m = re.search(r"run：(\d+) 项，通过 (\d+)", out)
    if m:
        return int(m.group(2)), int(m.group(1))
    return None

def main():
    src = os.path.abspath(sys.argv[1])
    tmp = tempfile.mkdtemp(prefix="jenny_mod_mut_", dir="/tmp")
    try:
        dst = os.path.join(tmp, "w")
        shutil.copytree(src, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules"))
        os.symlink(os.path.realpath(os.path.join(src, "compiler", "node_modules")), os.path.join(dst, "compiler", "node_modules"))
        target = os.path.join(dst, "library/std/slice/mod.jn")
        orig = open(target).read()
        probes = os.path.join(dst, "docs/tests/2026-12-11_s0_slice_mod_acceptance_probes")
        killed = 0
        for mid, desc, old, new in MUTATIONS:
            assert orig.count(old) == 1, (mid, old, orig.count(old))
            open(target, "w").write(orig.replace(old, new))
            rc, out = run(["node", "compiler/src/jenny.ts", "test", "library/std/slice/mod.jni"], dst)
            bp = summary(out)
            bp_s = f"{bp[0]}/{bp[1]}" if bp else "check-fail"
            ho_pass = ho_total = 0
            failed = []
            check_fail = False
            for h in HOLDOUTS:
                rc, out = run(["node", "compiler/src/jenny.ts", "test", os.path.join(probes, h)], dst)
                s = summary(out)
                if not s:
                    check_fail = True
                    failed.append(h + ":check")
                    continue
                ho_pass += s[0]
                ho_total += s[1]
                failed += [ln.split("：")[0].strip("✗ ").split(" ")[0] for ln in out.splitlines() if ln.startswith("✗")]
            k = check_fail or ho_pass < ho_total
            killed += k
            print(f"{mid}\t{desc}\tblueprint={bp_s}\tholdout={ho_pass}/{ho_total}\tfailed={','.join(failed) or '-'}\t{'KILLED' if k else 'SURVIVED'}", flush=True)
            open(target, "w").write(orig)
        print(f"killed {killed}/{len(MUTATIONS)}")
    finally:
        shutil.rmtree(tmp)

if __name__ == "__main__":
    main()
