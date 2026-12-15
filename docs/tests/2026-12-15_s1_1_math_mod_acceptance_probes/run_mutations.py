#!/usr/bin/env python3
"""Withdrawal mutations for library/std/math/mod.jn (acceptance line, T-20261215-s1-1-math-mod).

Usage: python3 run_mutations.py <repo-or-worktree> [M1 M2 ...]
Copies the tree into /tmp, applies one mutation at a time, runs `std_test --stage accepting --c99` (both
backends, 64-bit) with ext_pkg/holdout_math_mod.jni plus f32_dispatch.jn on C99, then removes the copy.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(sys.argv[1])
TARGET = "library/std/math/mod.jn"
PROBES = "docs/tests/2026-12-15_s1_1_math_mod_acceptance_probes/ext_pkg"


def in_impl(trait, ty, old, new):
    def go(src):
        a = src.index(f"impl {trait} for {ty} {{")
        b = src.find("\nimpl ", a)
        b = len(src) if b < 0 else b
        assert src.count(old, a, b) == 1, (trait, ty, old)
        return src[:a] + src[a:b].replace(old, new) + src[b:]
    return go


def drop_impl(trait, ty):
    def go(src):
        a = src.index(f"impl {trait} for {ty} {{")
        b = src.find("\nimpl ", a)
        return src[:a] + ("" if b < 0 else src[b + 1:])
    return go


def swap(trait, ty, x, y):
    def go(src):
        s = in_impl(trait, ty, f"return {x}(", "return @@(")(src)
        s = in_impl(trait, ty, f"return {y}(", f"return {x}(")(s)
        return in_impl(trait, ty, "return @@(", f"return {y}(")(s)
    return go


MUTANTS = [
    ("M1", "SignedMathExt i64: div_euclid <-> rem_euclid", swap("SignedMathExt", "i64", "div_euclid", "rem_euclid")),
    ("M2", "UnsignedMathExt u64: gcd forwards to lcm",
     in_impl("UnsignedMathExt", "u64", "return gcd(self, other)", "return lcm(self, other) ?? self")),
    ("M3", "FloatMathExt f64: to_radians <-> to_degrees", swap("FloatMathExt", "f64", "to_radians", "to_degrees")),
    ("M4", "FloatMathExt f64: expm1 <-> ln_1p", swap("FloatMathExt", "f64", "expm1", "ln_1p")),
    ("M5", "IntMathExt i64: clamp lo / hi swapped", in_impl("IntMathExt", "i64", "clamp(self, lo, hi)", "clamp(self, hi, lo)")),
    ("M6", "IntMathExt i8: clamp lo / hi swapped", in_impl("IntMathExt", "i8", "clamp(self, lo, hi)", "clamp(self, hi, lo)")),
    ("M7", "SignedMathExt i16: rem_euclid operands swapped", in_impl("SignedMathExt", "i16", "rem_euclid(self, rhs)", "rem_euclid(rhs, self)")),
    ("M8", "SignedMathExt i32: next_power_of_two uses checked_pow",
     in_impl("SignedMathExt", "i32", "next_power_of_two_signed(self)", "checked_pow(self, 1)")),
    ("M9", "SignedMathExt i8: is_power_of_two negated", in_impl("SignedMathExt", "i8", "return is_power_of_two_signed", "return !is_power_of_two_signed")),
    ("M10", "UnsignedMathExt u8: lcm rewritten as checked_mul", in_impl("UnsignedMathExt", "u8", "lcm(self, other)", "self.checked_mul(other)")),
    ("M11", "UnsignedMathExt u32: ilog2 off by one", in_impl("UnsignedMathExt", "u32", "return ilog2(self)", "return ilog2(self) + 1")),
    ("M12", "IntMathExt u16: midpoint as (self + other) / 2", in_impl("IntMathExt", "u16", "midpoint(self, other)", "(self + other) / 2")),
    ("M13", "FloatMathExt f64: midpoint as (self + other) / 2", in_impl("FloatMathExt", "f64", "midpoint_float(self, other)", "(self + other) / 2.0")),
    ("M14", "FloatMathExt f64: lerp endpoints swapped", in_impl("FloatMathExt", "f64", "lerp(self, end, t)", "lerp(end, self, t)")),
    ("M15", "FloatMathExt f32: to_radians <-> to_degrees (f32 impl only)", swap("FloatMathExt", "f32", "to_radians", "to_degrees")),
    ("M16", "FloatMathExt f32: expm1 <-> ln_1p (f32 impl only)", swap("FloatMathExt", "f32", "expm1", "ln_1p")),
    ("M17", "FloatMathExt f64: approx_eq ignores eps", in_impl("FloatMathExt", "f64", "approx_eq(self, other, eps)", "approx_eq(self, other, 0.0)")),
    ("M18", "IntMathExt u64 impl removed", drop_impl("IntMathExt", "u64")),
    ("M19", "SignedMathExt i64: gcd_signed recurses into the method itself",
     in_impl("SignedMathExt", "i64", "return gcd_signed(self, other)", "return self.gcd_signed(other)")),
]


def main():
    tmp = tempfile.mkdtemp(prefix="jenny_mathmod_mut_", dir="/tmp")
    dst = os.path.join(tmp, "wt")
    only = set(sys.argv[2:])
    try:
        shutil.copytree(ROOT, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules", ".jenny-cache"))
        os.symlink(os.path.realpath(os.path.join(ROOT, "compiler/node_modules")), os.path.join(dst, "compiler/node_modules"))
        path = os.path.join(dst, TARGET)
        orig = open(path).read()
        for mid, desc, fn in [("M0", "control: unmodified", lambda s: s)] + MUTANTS:
            if only and mid not in only:
                continue
            mutated = fn(orig)
            assert mid == "M0" or mutated != orig, mid
            open(path, "w").write(mutated)
            rpt = os.path.join(tmp, f"{mid}.json")
            p = subprocess.run(["node", "tools/std_test.ts", "library/std/math/mod", "--stage", "accepting", "--c99",
                                "--c99-sanitize", "off", "--holdout", f"{PROBES}/holdout_math_mod.jni", "--report-out", rpt],
                               cwd=dst, capture_output=True, text=True)
            head = p.stdout + p.stderr
            line = {"id": mid, "desc": desc, "exit": p.returncode}
            if os.path.exists(rpt):
                r = json.load(open(rpt))
                c2 = r["c2_correctness"]
                line["c1_errors"] = r["c1_static"].get("errors")
                line["jrt_bp"] = f'{c2["blueprint_passed"]}/{c2["blueprint_total"]}'
                line["jrt_ho"] = f'{c2["holdout_passed"]}/{c2["holdout_total"]}'
                line["jrt_ho_failed"] = [t["name"].split(" ")[0] + " " + t["name"].split(" ")[1] for t in c2["tests"]
                                         if t["source"] == "holdout" and t["kind"] != "pass"]
            m = re.search(r"64-bit=\w+\(bp=(\S+?),live=\d+,ho=(\S+?)\)", head)
            line["c99_bp"], line["c99_ho"] = (m.group(1), m.group(2)) if m else ("-", "-")
            q = subprocess.run(["node", "compiler/src/jenny.ts", "run", f"{PROBES}/f32_dispatch.jn", "--all", "--backend=c99"],
                               cwd=dst, capture_output=True, text=True)
            m = re.search(r"SUMMARY pass=(\d+) fail=\d+ total=(\d+)", q.stdout)
            line["f32_c99"] = f"{m.group(1)}/{m.group(2)}" if m else "FAIL"
            print(json.dumps(line, ensure_ascii=False), flush=True)
            open(path, "w").write(orig)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
