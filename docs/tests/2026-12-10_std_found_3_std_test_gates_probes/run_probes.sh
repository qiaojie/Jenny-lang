#!/usr/bin/env bash
# Std-Found-3 acceptance holdout probes (claude-acceptance, 2026-12-10).
# Real CLI entry only: node tools/std_test.ts ...
# Fixtures are generated into a temp dir (no .jni/.jn committed, so impact_scan / E33 are unaffected).
#
# Usage (from repo root):  bash docs/tests/2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh
# Each line prints: <probe id> expect=<code> got=<code> <OK|MISMATCH>
set -u
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
T="$(mktemp -d /tmp/sf3_probes_XXXXXX)"
trap 'rm -rf "$T"' EXIT
CLI=(node "$ROOT/tools/std_test.ts")
FAILS=0

check() { # id expect got
  if [ "$2" = "$3" ]; then echo "$1 expect=$2 got=$3 OK"; else echo "$1 expect=$2 got=$3 MISMATCH"; FAILS=$((FAILS+1)); fi
}

pkg() { # dir name
  mkdir -p "$1"; printf '[package]\nname = "%s"\nversion = "0.1.0"\nedition = "2026"\n' "$2" > "$1/Tapestry.toml"
}

# ---------- H01: max_allocs=0, allocation hidden in a helper module (inclusive count) ----------
D="$T/h01"; pkg "$D" hpkg
cat > "$D/helper.jni" <<'EOF'
# Helper

```jenny_decl
module hpkg.helper
pub fn boxed(x: i64) -> i64
```
EOF
cat > "$D/helper.jn" <<'EOF'
module hpkg.helper
pub fn boxed(x: i64) -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(x)
  return v[0]
}
EOF
cat > "$D/m.jni" <<'EOF'
# Module

<!-- std_test: max_allocs=0 -->

```jenny_decl
module hpkg.m
pub struct Acc {
  pub v: i64,
}
impl Acc {
  pub fn bump(self) -> i64
}
pub fn via_helper(x: i64) -> i64
```

```jenny_test
test "via helper" {
  assert(via_helper(3) == 4)
}
test "method alloc" {
  val a: Acc = Acc { v: 2 }
  assert(a.bump() == 3)
}
```
EOF
cat > "$D/m.jn" <<'EOF'
module hpkg.m
import hpkg.helper
pub struct Acc {
  pub v: i64,
}
impl Acc {
  pub fn bump(self) -> i64 {
    return self.v + 1
  }
}
pub fn via_helper(x: i64) -> i64 {
  return helper.boxed(x) + 1
}
EOF
"${CLI[@]}" "$D/m" --stage preflight --no-revdeps >/dev/null 2>&1; check H01_helper_alloc_inclusive 1 $?

# ---------- H02: max_allocs=0, allocation inside an impl method (.jni decl + .jn impl pairing) ----------
cat > "$D/m.jn" <<'EOF'
module hpkg.m
pub struct Acc {
  pub v: i64,
}
impl Acc {
  pub fn bump(self) -> i64 {
    var t: Vec<i64> = Vec.new()
    t.push(self.v)
    return t[0] + 1
  }
}
pub fn via_helper(x: i64) -> i64 {
  return x + 1
}
EOF
"${CLI[@]}" "$D/m" --stage coding >/dev/null 2>&1; check H02_method_alloc_coding 1 $?

# ---------- H03: budget comment placed AFTER the first fence (silently ignored -> fail-open) ----------
python3 - "$D/m.jni" <<'EOF'
import sys
p = sys.argv[1]; s = open(p).read()
s = s.replace("<!-- std_test: max_allocs=0 -->\n\n", "") + "\n<!-- std_test: max_allocs=0 -->\n"
open(p, "w").write(s)
EOF
"${CLI[@]}" "$D/m" --stage coding >/dev/null 2>&1; check H03_budget_after_fence_must_fail_closed 1 $?

# ---------- H04: max_allocs=0 enforced on allocating scale points (preflight) ----------
Z="$T/h04"; pkg "$Z/pkg" zpkg
cat > "$Z/pkg/m.jni" <<'EOF'
# Zero alloc module

<!-- std_test: max_allocs=0 -->

```jenny_decl
module zpkg.m
pub fn f(n: i64) -> i64
```

```jenny_test
test "small f" {
  assert(f(3) == 3)
}
```
EOF
cat > "$Z/pkg/m.jn" <<'EOF'
module zpkg.m
pub fn f(n: i64) -> i64 {
  if n > 10 {
    var v: Vec<i64> = Vec.new()
    v.push(n)
    return v[0]
  }
  return n
}
EOF
cat > "$Z/scale.jni" <<'EOF'
# Scale

```jenny_decl
import zpkg.m
```

```jenny_test
test "scale_f@N=16" {
  assert(m.f(16) == 16)
}
test "scale_f@N=64" {
  assert(m.f(64) == 64)
}
test "scale_f@N=256" {
  assert(m.f(256) == 256)
}
```
EOF
"${CLI[@]}" "$Z/pkg/m" --stage preflight --no-revdeps --no-c99 --scale-probe "$Z/scale.jni" >/dev/null 2>&1; check H04_scale_points_zero_alloc 1 $?
"${CLI[@]}" "$Z/pkg/m" --stage coding --scale-probe "$Z/scale.jni" >/dev/null 2>&1; check H04b_coding_does_not_enforce_scale 0 $?

# ---------- H05: unterminated header comment (silently ignored -> fail-open) ----------
sed -i 's/<!-- std_test: max_allocs=0 -->/<!-- std_test: max_allocs=0/' "$Z/pkg/m.jni"
"${CLI[@]}" "$Z/pkg/m" --stage preflight --no-revdeps --no-c99 --scale-probe "$Z/scale.jni" >/dev/null 2>&1; check H05_unterminated_header_must_fail_closed 1 $?

# ---------- H06: scale alpha budget on real library/std/math/mod default probe ----------
"${CLI[@]}" library/std/math/mod --stage preflight --no-revdeps --no-c99 --max-scale-alpha 0.01 >/dev/null 2>&1; check H06_alpha_tight 1 $?
"${CLI[@]}" library/std/math/mod --stage preflight --no-revdeps --no-c99 --max-scale-alpha 5 >/dev/null 2>&1; check H06b_alpha_loose 0 $?
OUT="$("${CLI[@]}" library/std/math/mod --stage coding --max-scale-alpha 0.01 --max-step-ratio 1.0 2>&1)"; RC=$?
check H06c_coding_scale_budget_no_leak 0 $RC
if printf '%s' "$OUT" | grep -qi 'scale\|N='; then echo "H06c_leak_check MISMATCH (scale probe name leaked)"; FAILS=$((FAILS+1)); else echo "H06c_leak_check OK"; fi

# ---------- H07/H08: out-of-tree holdout against real std.cmp (member import / module-qualified / generic struct / bare asserts) ----------
H="$T/h07"; mkdir -p "$H"
cat > "$H/cmp_member.jni" <<'EOF'
# cmp member import holdout

```jenny_decl
import std.cmp.{min, clamp, Reverse}
```

```jenny_test
test "member min clamp" {
  assert(min(4, -2) == -2)
  assert(clamp(99, 0, 10) == 10)
}
test "member struct" {
  val a: Reverse<i64> = Reverse<i64> { value: 1 }
  val b: Reverse<i64> = Reverse<i64> { value: 2 }
  assert(a > b)
}
min(8, 3) => 3
clamp(-9, -5, 5) => -5
```
EOF
cat > "$H/cmp_qual.jni" <<'EOF'
# cmp qualified holdout

```jenny_decl
import std.cmp
```

```jenny_test
test "qual max" {
  assert(cmp.max(4, -2) == 4)
}
test "qual struct" {
  val a: cmp.Reverse<i64> = cmp.Reverse<i64> { value: 5 }
  val b: cmp.Reverse<i64> = cmp.Reverse<i64> { value: 7 }
  assert(a > b)
}
cmp.max(1, 2) => 2
```
EOF
"${CLI[@]}" library/std/cmp/mod --stage accepting --no-revdeps --holdout "$H/cmp_member.jni" >/dev/null 2>&1; check H07_std_member_import_holdout_c6 0 $?
"${CLI[@]}" library/std/cmp/mod --stage accepting --no-revdeps --holdout "$H/cmp_qual.jni" >/dev/null 2>&1; check H08_std_qualified_holdout_c6 0 $?

# ---------- H09: same-stem holdout (ext/samestem/mod.jni vs target */mod.jni, same test name as blueprint) ----------
S="$T/h09"; mkdir -p "$S/hpkg/m" "$S/ext/samestem"
printf '[package]\nname = "spkg"\nversion = "0.1.0"\nedition = "2026"\n\n[modules]\nm = { vis = "pub" }\n' > "$S/hpkg/Tapestry.toml"
cat > "$S/hpkg/m/mod.jni" <<'EOF'
# spkg.m

```jenny_decl
module spkg.m
pub fn inc(x: i64) -> i64
```

```jenny_test
test "inc basic" {
  assert(inc(3) == 4)
}
inc(1) => 2
```
EOF
printf 'module spkg.m\npub fn inc(x: i64) -> i64 {\n  return x + 1\n}\n' > "$S/hpkg/m/mod.jn"
cat > "$S/ext/samestem/mod.jni" <<'EOF'
# same stem holdout

```jenny_decl
import spkg.m
```

```jenny_test
test "inc basic" {
  assert(m.inc(100) == 101)
}
```
EOF
"${CLI[@]}" "$S/hpkg/m/mod" --stage accepting --no-revdeps --holdout "$S/ext/samestem/mod.jni" --report-out "$S/r.json" >/dev/null 2>&1; check H09_same_stem_holdout 0 $?
node -e 'const c=require(process.argv[1]).c6.bits64; if(c.holdout.total!==1||c.blueprint.total!==2){console.log("H09_counts MISMATCH",c.holdout.total,c.blueprint.total);process.exit(1)} console.log("H09_counts OK")' "$S/r.json" || FAILS=$((FAILS+1))

# ---------- H10: R-Std-7 on a scratch copy of library/std (Production tier / header relax / unlisted std / U+3000) ----------
C="$T/repo"; mkdir -p "$C"
(cd "$ROOT" && tar --exclude=.git --exclude=compiler/node_modules --exclude=.jenny-cache -cf - tools compiler/src compiler/runtime compiler/package.json library benchmarks) | tar -xf - -C "$C"
ln -s "$(readlink -f "$ROOT/compiler/node_modules")" "$C/compiler/node_modules"
python3 - "$C" <<'EOF'
import sys
c = sys.argv[1]
p = c + "/library/std/CHECKLIST.md"; s = open(p).read()
s = s.replace("| `std.mem` | Pure | `Prototype` |", "| `std.mem` | Pure | `Production` |"); open(p, "w").write(s)
p = c + "/library/std/mem/mod.jni"; s = open(p).read(); i = s.index("```")
s = s[:i] + "<!-- std_test: tier=Prototype -->\n\n" + s[i:]; open(p, "w").write(s)
EOF
(cd "$C" && node tools/std_test.ts library/std/mem/mod --stage preflight --no-c99 --no-revdeps --report-out "$C/r10.json" >/dev/null 2>&1); check H10_production_header_relax_blocked 1 $?
node -e 'const e=require(process.argv[1]).english_gate; const ok=e.tier==="Production"&&e.header_relax_ignored===true&&e.enforced&&!e.passed; console.log("H10_fields", ok?"OK":"MISMATCH "+JSON.stringify(e)); process.exit(ok?0:1)' "$C/r10.json" || FAILS=$((FAILS+1))
mkdir -p "$C/library/std/zz"
printf '# zz\n\n```jenny_decl\nmodule std.zz\npub fn one() -> i64\n```\n' > "$C/library/std/zz/mod.jni"
printf 'module std.zz\n// ideographic space\xe3\x80\x80here\npub fn one() -> i64 { return 1 }\n' > "$C/library/std/zz/mod.jn"
(cd "$C" && node tools/std_test.ts library/std/zz/mod --stage coding >/dev/null 2>&1); check H10b_unlisted_std_u3000_blocked 1 $?
(cd "$C" && node tools/std_test.ts "$C/library/std/zz/mod.jn" --stage coding >/dev/null 2>&1); check H10c_unlisted_std_abs_path_blocked 1 $?

# ======== Rework round (2026-12-10 review) : R1 edge shapes ========
E="$T/h11"; pkg "$E" epkg
mk_e() { # $1 = header line(s) ; $2 = line ending (lf|crlf) ; $3 = fence indent
  printf '# E\n\n%b\n\n%s```jenny_decl\nmodule epkg.m\npub fn g(x: i64) -> i64\n%s```\n\n```jenny_test\ntest "g case" {\n  assert(g(1) == 2)\n}\n```\n' "$1" "$3" "$3" > "$E/m.jni"
  if [ "$2" = crlf ]; then sed -i 's/$/\r/' "$E/m.jni"; fi
}
printf 'module epkg.m\npub fn g(x: i64) -> i64 {\n  var v: Vec<i64> = Vec.new()\n  v.push(x)\n  return v[0] + 1\n}\n' > "$E/m.jn"
mk_e '<!-- std_test max_allocs=0 -->' lf ''
"${CLI[@]}" "$E/m" --stage coding >/dev/null 2>&1; check H11_header_missing_colon 1 $?
mk_e '<!-- std_test: max_allocs=0\n\n<!-- unrelated note -->' lf ''
"${CLI[@]}" "$E/m" --stage coding >/dev/null 2>&1; check H12_unterminated_then_other_comment 1 $?
mk_e '<!-- std_test: max_allocs=0 -->' crlf ''
"${CLI[@]}" "$E/m" --stage coding >/dev/null 2>&1; check H13_crlf_valid_header_enforced 1 $?
mk_e '<!-- std_test: max_allocs=0 -->' lf '   '
"${CLI[@]}" "$E/m" --stage coding >/dev/null 2>&1; check H14_indented_fence_valid_header_enforced 1 $?
printf 'module epkg.m\npub fn g(x: i64) -> i64 {\n  return x + 1\n}\n' > "$E/m.jn"
mk_e '<!-- std_test: max_allocs=0 -->' crlf ''
"${CLI[@]}" "$E/m" --stage coding >/dev/null 2>&1; check H15_crlf_valid_header_zero_alloc_passes 0 $?
mk_e '<!-- unrelated note -->\n<!-- std_test: max_allocs=0, tier=Prototype -->' lf ''
"${CLI[@]}" "$E/m" --stage coding >/dev/null 2>&1; check H16_valid_header_with_other_comment_passes 0 $?

echo "TOTAL_MISMATCH=$FAILS"
