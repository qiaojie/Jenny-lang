#!/usr/bin/env bash
set -euo pipefail
ROOT="${1:-$(cd "$(dirname "$0")/../../.." && pwd)}"
DIR="$ROOT/docs/tests/2026-12-11_metaprog_revision_probes"

for f in p16_spun_decode_equiv.jn p29b_spun_write_all_equiv.jn; do
  echo "=== $f : check ==="
  node "$ROOT/compiler/src/jenny.ts" check "$DIR/$f"
  echo "=== $f : jrt ==="
  node "$ROOT/compiler/src/jenny.ts" run --fn main "$DIR/$f"
  echo "=== $f : c99 --rt-audit=alloc ==="
  OUT="$(node "$ROOT/compiler/src/jenny.ts" run --backend=c99 --rt-audit=alloc --fn main "$DIR/$f" 2>&1)"
  echo "$OUT"
  echo "$OUT" | grep -q "^0$"
  echo "$OUT" | grep -q "JENNY_AUDIT_LIVE_ALLOCS(main)=0"
done
echo "ALL_PROBES_PASSED (2/2 x 3 checks = 6/6)"
