#!/usr/bin/env python3
"""Revert-mutation harness for std.math.int (acceptance line, T-20261215-s1-1-math-int).

Usage: python3 run_mutations.py <worktree-root> [M1 M2 ...]
Copies the worktree to a fresh /tmp directory (excluding .git, node_modules and .jenny-cache,
keeping docs/), links compiler/node_modules, applies each mutation to library/std/math/int.jn
one at a time, runs `std_test --stage accepting --no-c99` with the holdout probe, then the H08
compile-time parity probe (`jenny run ctfe_math_int.jn --fn h08_const_parity`), prints one JSON
line per mutant and restores the original file between mutations.
Experiments E1/E2 additionally strip the `requires` lines of int.jni inside the /tmp copy only
(simulating contract erasure) and run the H09 fault entries. Never touches the source worktree.
"""
import json, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.abspath(sys.argv[1])
PROBES = "docs/tests/2026-12-15_s1_1_math_int_acceptance_probes"
TARGET = "library/std/math/int.jn"
BLUEPRINT = "library/std/math/int.jni"

def section(src, name):
    a = src.index(f"pub const fn {name}<")
    nxt = src.find("\npub ", a + 1)
    b = (nxt + 1) if nxt != -1 else len(src)
    return a, b

def rep_in(name, old, new):
    def f(src):
        a, b = section(src, name)
        body = src[a:b]
        assert old in body, (name, old)
        return src[:a] + body.replace(old, new, 1) + src[b:]
    return f

def body_of(name, new_body):
    def f(src):
        a, b = section(src, name)
        head = src[a:src.index("{", a) + 1]
        return src[:a] + head + "\n" + new_body.rstrip("\n") + "\n}\n\n" + src[b:].lstrip("\n")
    return f

MUTANTS = [
    ("M1", "rem_euclid drops the b == -1 guard (MIN % -1 overflows)",
     rep_in("rem_euclid", "  if b == neg_one {\n    return zero\n  }\n", "")),
    ("M2", "div_euclid negative-divisor quadrant adjusts the wrong way",
     rep_in("div_euclid", "      return q + one", "      return q - one")),
    ("M3", "rem_euclid computes r + (0 - b) for negative b (negates T.MIN)",
     rep_in("rem_euclid", "      return r - b", "      return r + (zero - b)")),
    ("M4", "midpoint rounds toward zero (division instead of arithmetic shift)",
     body_of("midpoint", "  val two: T = (2).as<T>()\n  return (a & b) + (a ^ b) / two")),
    ("M5", "midpoint uses the overflowing sum",
     body_of("midpoint", "  val one_u32: u32 = 1\n  return (a + b).wrapping_shr(one_u32)")),
    ("M6", "checked_pow squares after the final bit (spurious overflow)",
     body_of("checked_pow", """  val one: T = (1).as<T>()
  val zero_u32: u32 = 0
  val one_u32: u32 = 1
  var acc: T = one
  var cur: T = base
  var e: u32 = exp
  while e > zero_u32 {
    if (e & one_u32) != zero_u32 {
      val next_acc: T? = acc.checked_mul(cur)
      if next_acc is some(v) {
        acc = v
      } else {
        return null
      }
    }
    e = e.wrapping_shr(one_u32)
    val next_cur: T? = cur.checked_mul(cur)
    if next_cur is some(v) {
      cur = v
    } else {
      return null
    }
  }
  return acc""")),
    ("M7", "next_power_of_two off by one (leading_zeros of n instead of n - 1)",
     rep_in("next_power_of_two", "val lz: isize = (n - one).leading_zeros()", "val lz: isize = n.leading_zeros()")),
    ("M8", "next_power_of_two never reports overflow",
     rep_in("next_power_of_two", "  if lz == 0 {", "  if lz < 0 {")),
    ("M9", "lcm multiplies before dividing",
     body_of("lcm", """  val zero: T = (0).as<T>()
  if a == zero || b == zero {
    return zero
  }
  val g: T = gcd(a, b)
  val p: T? = a.checked_mul(b)
  if p is some(v) {
    return v / g
  }
  return null""")),
    ("M10", "gcd_signed drops the |T.MIN| -> null check",
     rep_in("gcd_signed", "  if x == T.MIN {\n    return null\n  }\n", "")),
    ("M11", "gcd_signed drops the y == -1 guard (MIN % -1 overflows)",
     rep_in("gcd_signed", "    if y == neg_one {\n      return one\n    }\n", "")),
    ("M12", "next_power_of_two_signed overflow threshold off by one",
     rep_in("next_power_of_two_signed", "  if lz < 2 {", "  if lz < 1 {")),
    ("M13", "is_power_of_two_signed accepts zero",
     rep_in("is_power_of_two_signed", "n > zero &&", "n >= zero &&")),
    ("M14", "ilog2 off by one",
     rep_in("ilog2", "T.BITS.as<isize>() - 1 - n.leading_zeros()", "T.BITS.as<isize>() - n.leading_zeros()")),
    ("M15", "clamp returns v instead of lo below the range",
     rep_in("clamp", "  if v < lo {\n    return lo", "  if v < lo {\n    return v")),
    ("M16", "div_euclid skips the adjustment for negative divisors",
     rep_in("div_euclid", "    if b > zero {\n      return q - one\n    } else {\n      return q + one\n    }",
            "    if b > zero {\n      return q - one\n    }")),
    ("M17", "checked_pow drops the exp == 0 shortcut",
     rep_in("checked_pow", "  if exp == zero_u32 {\n    return one\n  }\n", "")),
    ("M18", "gcd swaps the modulo operands",
     rep_in("gcd", "    val r: T = x % y", "    val r: T = y % x")),
    ("M19", "midpoint loses const",
     lambda s: s.replace("pub const fn midpoint", "pub fn midpoint", 1)),
    ("M20", "ilog2 rewritten as a shift loop (same results, O(log n))",
     body_of("ilog2", """  val zero: T = (0).as<T>()
  val one_u32: u32 = 1
  if n == zero {
    return (zero / n).as<isize>()
  }
  var m: T = n
  var r: isize = -1
  while m != zero {
    m = m.wrapping_shr(one_u32)
    r += 1
  }
  return r""")),
]

def run(cmd, cwd, timeout=900):
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)

def std_line(dst, rpt):
    p = run(["node", "tools/std_test.ts", "library/std/math/int", "--stage", "accepting", "--no-c99",
             "--holdout", f"{PROBES}/holdout_math_int.jni", "--report-out", rpt], dst)
    line = {"exit": p.returncode}
    if os.path.exists(rpt):
        r = json.load(open(rpt))
        c2 = r["c2_correctness"]
        line["c1_errors"] = r["c1_static"].get("errors")
        line["blueprint"] = f'{c2["blueprint_passed"]}/{c2["blueprint_total"]}'
        line["holdout"] = f'{c2["holdout_passed"]}/{c2["holdout_total"]}'
        line["failed"] = [t["name"][:4] if t["source"] == "holdout" else "bp:" + t["name"][:12] for t in c2["tests"] if t["kind"] != "pass"]
        line["c5_steps"] = (r.get("c5_budget") or {}).get("steps") if isinstance(r.get("c5_budget"), dict) else None
        line["gate_passed"] = r["gate_passed"]
        if not r["gate_passed"]:
            line["first_failure"] = (r.get("gate_failures") or [""])[0][:160]
    else:
        line["stdout_tail"] = (p.stdout + p.stderr)[-300:]
    return line

def h08(dst):
    h = run(["node", "compiler/src/jenny.ts", "run", f"{PROBES}/ctfe_math_int.jn", "--fn", "h08_const_parity"], dst, 300)
    if h.returncode == 0:
        return "pass"
    codes = sorted(set(re.findall(r"E0\d{3}_[A-Z_]+", h.stdout + h.stderr)))
    tail = (h.stdout + h.stderr).strip().splitlines()[-1][:100]
    return "FAIL:" + (",".join(codes) if codes else tail)

def main():
    tmp = tempfile.mkdtemp(prefix="jenny_mathint_mut_", dir="/tmp")
    dst = os.path.join(tmp, "wt")
    shutil.copytree(ROOT, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules", ".jenny-cache"))
    os.symlink(os.path.realpath(os.path.join(ROOT, "compiler/node_modules")), os.path.join(dst, "compiler/node_modules"))
    path = os.path.join(dst, TARGET)
    bp_path = os.path.join(dst, BLUEPRINT)
    orig = open(path).read()
    bp_orig = open(bp_path).read()
    only = set(sys.argv[2:])
    try:
        for mid, desc, fn in MUTANTS:
            if only and mid not in only:
                continue
            mutated = fn(orig)
            assert mutated != orig, mid
            open(path, "w").write(mutated)
            line = {"id": mid, "desc": desc}
            line.update(std_line(dst, os.path.join(tmp, f"{mid}.json")))
            line["h08"] = h08(dst)
            print(json.dumps(line, ensure_ascii=False), flush=True)
            open(path, "w").write(orig)
        if not only or "E1" in only or "E2" in only:
            # E1: requires erased, real implementation -> the unconditional guards must still fault.
            # E2: requires erased, ilog2 / clamp guards removed -> silent wrong values (guards are load-bearing).
            erased = re.sub(r"\n  requires [^\n]*", "", bp_orig)
            assert erased != bp_orig
            open(bp_path, "w").write(erased)
            for eid, impl in (("E1", orig), ("E2", orig.replace("  if n == zero {\n    return (zero / n).as<isize>()\n  }\n", "")
                                                   .replace("  if lo > hi {\n    return lo / (lo - lo)\n  }\n", ""))):
                if eid == "E2":
                    assert impl != orig
                open(path, "w").write(impl)
                res = {}
                for f in ("f1_ilog2_zero", "f6_ilog2_zero_u8", "f5_clamp_inverted", "f3_div_euclid_by_zero", "f2_div_euclid_min_neg1"):
                    for be in ("js", "c99"):
                        r = run(["node", "compiler/src/jenny.ts", "run", f"{PROBES}/fault_math_int.jn", "--fn", f, f"--backend={be}"], dst, 300)
                        out = (r.stdout + r.stderr)
                        m = re.search(r"(DIVIDE_BY_ZERO|INTEGER_OVERFLOW|CONTRACT_VIOLATION|INDEX_OUT_OF_BOUNDS)", out)
                        res[f"{f}/{be}"] = m.group(1) if m else ("no-fault:" + out.strip().splitlines()[-1][:40] if out.strip() else "no-fault")
                print(json.dumps({"id": eid, "desc": "requires erased in /tmp copy" + ("" if eid == "E1" else " + ilog2/clamp guards removed"), "faults": res}, ensure_ascii=False), flush=True)
            open(path, "w").write(orig)
            open(bp_path, "w").write(bp_orig)
    finally:
        open(path, "w").write(orig)
        open(bp_path, "w").write(bp_orig)
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
