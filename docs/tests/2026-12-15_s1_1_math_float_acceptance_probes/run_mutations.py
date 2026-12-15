#!/usr/bin/env python3
"""Revert-mutation harness for std.math.float (acceptance line, T-20261215-s1-1-math-float).

Usage: python3 run_mutations.py <worktree-root> [M1 M2 ...]
Copies the worktree to a fresh /tmp directory (excluding .git, node_modules and .jenny-cache,
keeping docs/), links compiler/node_modules, applies each mutation to library/std/math/float.jn
one at a time, runs `std_test --stage accepting --no-c99` with the holdout probe, then the H08
compile-time parity probe (`jenny run ctfe_math_float.jn --fn h08_const_parity`), prints one JSON
line per mutant and restores the original file between mutations. Never touches the source worktree.
"""
import json, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.abspath(sys.argv[1])
PROBES = "docs/tests/2026-12-15_s1_1_math_float_acceptance_probes"
TARGET = "library/std/math/float.jn"

def section(src, name):
    a = re.search(r"pub (const )?fn " + re.escape(name) + "<", src).start()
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
        rest = src[b:].lstrip("\n")
        return src[:a] + head + "\n" + new_body.rstrip("\n") + "\n}\n" + ("\n" + rest if rest else "")
    return f

MUTANTS = [
    ("M1", "expm1 degrades to x.exp() - 1 (catastrophic cancellation near 0)",
     body_of("expm1", "  val one: T = (1.0).as<T>()\n  val e: T = x.exp()\n  return e - one")),
    ("M2", "ln_1p degrades to (1 + x).ln()",
     body_of("ln_1p", "  val one: T = (1.0).as<T>()\n  val u: T = one + x\n  return u.ln()")),
    ("M3", "lerp reverts to a + t * (b - a) (overflow at MIN/MAX)",
     body_of("lerp", "  return t.mul_add(b - a, a)")),
    ("M4", "midpoint_float reverts to (a + b) / 2 (overflow at MAX)",
     body_of("midpoint_float", "  val two: T = (2.0).as<T>()\n  return (a + b) / two")),
    ("M5", "signum maps -0.0 to +1.0 (sign test instead of copysign)",
     body_of("signum", "  if x.is_nan() {\n    return T.NAN\n  }\n  val zero: T = (0.0).as<T>()\n  val one: T = (1.0).as<T>()\n  if x < zero {\n    return zero - one\n  }\n  return one")),
    ("M6", "approx_eq drops the a == b shortcut (inf == inf becomes false)",
     rep_in("approx_eq", "  if a == b {\n    return true\n  }\n", "")),
    ("M7", "approx_eq drops the NaN guard",
     rep_in("approx_eq", "a.is_nan() || b.is_nan() || ", "")),
    ("M8", "expm1 polynomial truncated to degree 4 on |x| <= 0.5",
     body_of("expm1", """  val zero: T = (0.0).as<T>()
  if x == zero {
    return x
  }
  val half: T = (0.5).as<T>()
  if x.abs() <= half {
    var p: T = EXPM1_C4.as<T>()
    p = p.mul_add(x, EXPM1_C3.as<T>())
    p = p.mul_add(x, EXPM1_C2.as<T>())
    return (x * x).mul_add(p, x)
  }
  val exp_x: T = x.exp()
  val one: T = (1.0).as<T>()
  return exp_x - one""")),
    ("M9", "ln_1p drops the rounding correction of 1 + x for |x| > 0.25",
     rep_in("ln_1p", "  if x < one {\n    val err: T = x - (u - one)\n    return ln_u + err / u\n  }\n  val err: T = one - (u - x)\n  return ln_u + err / u", "  return ln_u")),
    ("M10", "ln_1p returns x for |x| < 1e-4 (tiny threshold too wide)",
     rep_in("ln_1p", "  val tiny: T = eps * quarter", "  val tiny: T = (0.0001).as<T>()")),
    ("M11", "lerp drops the opposite-sign branch",
     rep_in("lerp", "  if (a <= zero && b >= zero) || (a >= zero && b <= zero) {\n    return t.mul_add(b, (one - t) * a)\n  }\n", "")),
    ("M12", "lerp drops the monotonic clamp against b",
     rep_in("lerp", "  if (t > one) == (b > a) {\n    if b > x {\n      return b\n    }\n    return x\n  }\n  if b < x {\n    return b\n  }\n  return x", "  return x")),
    ("M13", "midpoint_float drops the subnormal-preserving branches",
     rep_in("midpoint_float", "  if abs_a < lo {\n    return a + (b / two)\n  }\n  if abs_b < lo {\n    return (a / two) + b\n  }\n", "")),
    ("M14", "expm1 drops the x == 0 shortcut (-0.0 loses its sign)",
     rep_in("expm1", "  if x == zero {\n    return x\n  }\n", "")),
    ("M15", "ln_1p drops the x == -1 -> -inf case",
     rep_in("ln_1p", "  if x == neg_one {\n    return T.NEG_INFINITY\n  }\n", "")),
    ("M16", "to_radians uses a 7-digit pi / 180",
     rep_in("to_radians", "DEG_TO_RAD_F64.as<T>()", "(0.0174533).as<T>()")),
    ("M17", "to_degrees uses 57.2958",
     rep_in("to_degrees", "RAD_TO_DEG_F64.as<T>()", "(57.2958).as<T>()")),
    ("M18", "expm1 polynomial range widened to |x| <= 2 (truncation error)",
     rep_in("expm1", "  val half: T = (0.5).as<T>()", "  val half: T = (2.0).as<T>()")),
    ("M19", "ln_1p drops the x < -1 -> NaN guard",
     rep_in("ln_1p", "x.is_nan() || x < neg_one", "x.is_nan()")),
    ("M20", "lerp loses const",
     lambda s: s.replace("pub const fn lerp", "pub fn lerp", 1)),
    ("M21", "midpoint_float loses const",
     lambda s: s.replace("pub const fn midpoint_float", "pub fn midpoint_float", 1)),
]

def run(cmd, cwd, timeout=900):
    return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)

def std_line(dst, rpt):
    p = run(["node", "tools/std_test.ts", "library/std/math/float", "--stage", "accepting", "--no-c99",
             "--holdout", f"{PROBES}/holdout_math_float.jni", "--report-out", rpt], dst)
    line = {"exit": p.returncode}
    if os.path.exists(rpt):
        r = json.load(open(rpt))
        c2 = r["c2_correctness"]
        line["c1_errors"] = r["c1_static"].get("errors")
        line["blueprint"] = f'{c2["blueprint_passed"]}/{c2["blueprint_total"]}'
        line["holdout"] = f'{c2["holdout_passed"]}/{c2["holdout_total"]}'
        line["failed"] = [t["name"][:4] if t["source"] == "holdout" else "bp:" + t["name"][:12] for t in c2["tests"] if t["kind"] != "pass"]
        line["gate_passed"] = r["gate_passed"]
        if not r["gate_passed"]:
            line["first_failure"] = (r.get("gate_failures") or [""])[0][:160]
    else:
        line["stdout_tail"] = (p.stdout + p.stderr)[-300:]
    return line

def h08(dst):
    h = run(["node", "compiler/src/jenny.ts", "run", f"{PROBES}/ctfe_math_float.jn", "--fn", "h08_const_parity"], dst, 300)
    if h.returncode == 0:
        return "pass"
    codes = sorted(set(re.findall(r"E0\d{3}_[A-Z_]+", h.stdout + h.stderr)))
    tail = (h.stdout + h.stderr).strip().splitlines()[-1][:100]
    return "FAIL:" + (",".join(codes) if codes else tail)

def main():
    tmp = tempfile.mkdtemp(prefix="jenny_mathfloat_mut_", dir="/tmp")
    dst = os.path.join(tmp, "wt")
    shutil.copytree(ROOT, dst, symlinks=True, ignore=shutil.ignore_patterns(".git", "node_modules", ".jenny-cache"))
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
            line = {"id": mid, "desc": desc}
            line.update(std_line(dst, os.path.join(tmp, f"{mid}.json")))
            line["h08"] = h08(dst)
            print(json.dumps(line, ensure_ascii=False), flush=True)
            open(path, "w").write(orig)
    finally:
        open(path, "w").write(orig)
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
