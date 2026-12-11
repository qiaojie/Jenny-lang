#!/usr/bin/env bash
# Usage: run_faults.sh <repo_root> [erase]
#   erase: strip every `requires` line from library/std/slice/ops.jni first (ONLY in a /tmp copy!)
#          to simulate the R-Std-1 `--unchecked` contract-erasure scenario.
# Each fault probe must end as FAULT_OK (INDEX_OUT_OF_BOUNDS / BAD_LENGTH); PASS, TIMEOUT or
# FAIL_NOT_BUILTIN_FAULT (e.g. a test-style assert failure) do not satisfy R-Std-1.
set -u
ROOT="$1"; MODE="${2:-}"
PROBES="$(cd "$(dirname "$0")" && pwd)/faults"
cd "$ROOT"
if [ "$MODE" = "erase" ]; then
  case "$ROOT" in /tmp/*) ;; *) echo "refuse to erase outside /tmp"; exit 2;; esac
  sed -i '/^  requires /d' library/std/slice/ops.jni
  echo "requires lines left in ops.jni: $(grep -c '^  requires ' library/std/slice/ops.jni)"
fi
for f in "$PROBES"/F*.jni; do
  n=$(basename "$f" .jni)
  for be in js c99; do
    out=$(timeout 60 node compiler/src/jenny.ts test "$f" --backend=$be --strict-handles 2>&1); rc=$?
    if [ $rc -eq 124 ]; then verdict=TIMEOUT
    elif echo "$out" | grep -q "通过 1，"; then verdict=PASS
    elif echo "$out" | grep -qE "INDEX_OUT_OF_BOUNDS|BAD_LENGTH"; then verdict=FAULT_OK
    else verdict=FAIL_NOT_BUILTIN_FAULT; fi
    why=$(echo "$out" | grep -oE "INDEX_OUT_OF_BOUNDS|BAD_LENGTH|CONTRACT_VIOLATION|requires|assertion failed|故障[^ ，。]*" | sort -u | tr '\n' ' ')
    echo "$n [$be] $verdict rc=$rc $why"
  done
done
