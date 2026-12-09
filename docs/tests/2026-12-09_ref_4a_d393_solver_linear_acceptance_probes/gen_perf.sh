#!/usr/bin/env bash
# 按需生成深链性能探针到 $1（默认 /tmp/acc4a_perf），不入库静态大 .jn（验收 SOP §3）
# 用法：bash gen_perf.sh /tmp/x && node ../2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/decl_only.ts <树根> /tmp/x/*.jn
set -e; O=${1:-/tmp/acc4a_perf}; mkdir -p "$O"
gen() { local n=$1 x=$2; local s="$x"; for ((i=1;i<n;i++)); do s="$s + $x"; done; echo "$s"; }
for N in 200 900; do
  printf 'fn f() -> u8 { return %s + 300 }\nfn main() -> i64 { return 0 }\n' "$(gen $N 1)" > "$O/lit_u8_$N.jn"
  printf 'struct N { next: N?, v: i64 }\nfn f(n: N) -> i64 { return %s }\nfn main() -> i64 { return 0 }\n' "$(gen $N n.next.v)" > "$O/fld_$N.jn"
  s="1"; for ((i=1;i<N;i++)); do s="$s << 1"; done
  printf 'fn f() -> u8 { return %s }\nfn main() -> i64 { return 0 }\n' "$s" > "$O/shl_$N.jn"
done
N=900
printf 'fn f(c: bool) -> u8 { return (if c { 1 } else { 2 }) + %s }\nfn main() -> i64 { return 0 }\n' "$(gen $N 1)" > "$O/shell_$N.jn"
printf 'fn f(p: u8?) -> u8 { return %s }\nfn main() -> i64 { return 0 }\n' "$(gen $N '(p ?? 1)')" > "$O/coal_$N.jn"
printf 'fn f(a: u8) -> u8 { return %s + a }\nfn main() -> i64 { return 0 }\n' "$(gen $N 1)" > "$O/mixr_$N.jn"
printf 'fn f() -> f32 { return %s + 1.5 + 16777217 }\nfn main() -> i64 { return 0 }\n' "$(gen $N 1)" > "$O/flt_$N.jn"
echo "生成于 $O"
