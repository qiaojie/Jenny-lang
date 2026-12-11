#!/usr/bin/env bash
# 复核探针：逐个 check；q03c 另跑 jrt 与 C99。只打印诊断码与结论行，不以退出码判定。
set -uo pipefail
ROOT="${1:-$(cd "$(dirname "$0")/../../.." && pwd)}"
DIR="$ROOT/docs/tests/2026-12-11_metaprog_rereview_probes"
J="$ROOT/compiler/src/jenny.ts"
for f in q01_impl_heap_target q02_impl_nullable_explicit_ret q02b_impl_nullable_self_ret q03a_static_path_nullable q03b_static_path_alias q03c_bounded_helper q04_blanket_nullable_impl r01_literal_to_string_payload r02_spin_error_stmt_today; do
  codes="$(node "$J" check "$DIR/$f.jn" 2>&1 | grep -oE '\[[EW][0-9]{4}' | tr -d '[' | sort -u | tr '\n' ' ')"
  echo "$f: ${codes:-OK}"
done
echo "--- q03c jrt ---"
node "$J" run --fn main "$DIR/q03c_bounded_helper.jn" 2>&1 | tail -n 2
echo "--- q03c c99 --rt-audit=alloc ---"
node "$J" run --backend=c99 --rt-audit=alloc --fn main "$DIR/q03c_bounded_helper.jn" 2>&1 | tail -n 2
echo "--- r01 jrt ---"
node "$J" run --fn main "$DIR/r01_literal_to_string_payload.jn" 2>&1 | tail -n 1
echo "--- r01 c99 --rt-audit=alloc ---"
node "$J" run --backend=c99 --rt-audit=alloc --fn main "$DIR/r01_literal_to_string_payload.jn" 2>&1 | tail -n 2
