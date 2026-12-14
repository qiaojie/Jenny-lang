#!/usr/bin/env bash
# 验收线留出探针矩阵（claude-acceptance，T-20261207-c99-1a-rt-core）
# 用法：bash docs/tests/2026-12-06_c99_1a_rt_core_probes/run_probes.sh [仓库根，默认按脚本位置推断]
# 产物只落在 mktemp 临时目录，结束即删。
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="${1:-$(cd "$HERE/../../.." && pwd)}"
RT="$ROOT/runtime/c99"
TMP="$(mktemp -d /tmp/jn_acc_probe_XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
ok()  { pass=$((pass+1)); echo "  ✅ $*"; }
bad() { fail=$((fail+1)); echo "  ❌ $*"; }

ALL=("$RT/rt_core.c" "$RT/rt_stack.c" "$RT/rt_arena.c" "$RT/rt_handle.c")
others() { local skip="$1"; for f in "${ALL[@]}"; do [[ "$(basename "$f")" == "$skip" ]] || printf '%s\n' "$f"; done; }

run_probe() { # cc label flags... ; probe name + included rt file come from globals
  local cc="$1" label="$2"; shift 2
  local bin="$TMP/${cc}_${label}_${PNAME}"
  mapfile -t rest < <(others "$PINC")
  if ! "$cc" -std=c11 -Wall -Wextra -Werror -DJENNY_RT_AUDIT_ALLOC=1 -DJENNY_RT_TEST_FATAL_TRAP=1 \
       -I"$RT" -I"$RT/tests" "$@" "$HERE/$PNAME.c" "${rest[@]}" -o "$bin" 2>"$bin.cerr"; then
    bad "$cc/$label/$PNAME 编译失败：$(head -3 "$bin.cerr")"; return; fi
  local out; out="$( (ulimit -s 512; "$bin") 2>&1 )"; local rc=$?
  if [[ $rc -ne 0 ]] || grep -q "runtime error" <<<"$out"; then bad "$cc/$label/$PNAME rc=$rc：$(grep -E 'FAIL|runtime error|ERROR' <<<"$out" | head -3)"
  else ok "$cc/$label/$PNAME：$(grep -E 'passed' <<<"$out" | tail -1)"; fi
}

for cc in clang gcc; do
  command -v "$cc" >/dev/null || { echo "跳过 $cc（未安装）"; continue; }
  echo "== $cc =="
  for spec in "h_core:rt_core.c" "h_stack:rt_stack.c" "h_arena:rt_arena.c" "h_handle:rt_handle.c"; do
    PNAME="${spec%%:*}"; PINC="${spec##*:}"
    run_probe "$cc" 64_ST1 -DJENNY_RT_SINGLE_THREADED=1
    run_probe "$cc" 64_ST0 -DJENNY_RT_SINGLE_THREADED=0 -pthread
    run_probe "$cc" 32_ST1 -m32 -DJENNY_RT_SINGLE_THREADED=1
    run_probe "$cc" 32_ST0 -m32 -DJENNY_RT_SINGLE_THREADED=0 -pthread
    run_probe "$cc" 64_san -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer -g
    [[ "$PNAME" == "h_stack" ]] && run_probe "$cc" 64_chunked_san -DJENNY_RT_FORCE_CHUNKED_FRAME_STACK=1 -fsanitize=address,undefined -fno-sanitize-recover=all -g
  done
  # H21-W 生产构建（不定义 JENNY_RT_TEST_FATAL_TRAP）：-Werror 零警告、零 *_for_test 符号
  for bits in 64 32; do
    for st in 1 0; do
      b="$TMP/${cc}_prod_${bits}_${st}"
      if "$cc" -std=c11 -Wall -Wextra -Werror -m$bits -DJENNY_RT_SINGLE_THREADED=$st -pthread -I"$RT" \
           "$HERE/h_abort.c" "${ALL[@]}" -o "$b" 2>"$b.cerr"; then
        syms=$(nm -g "$b" | grep -c '_for_test' || true)
        [[ "$syms" == "0" ]] && ok "$cc/prod_${bits}_ST$st：-Werror 0 警告、_for_test 符号 0" || bad "$cc/prod_${bits}_ST$st：_for_test 符号 $syms"
      else bad "$cc/prod_${bits}_ST$st 编译失败：$(head -3 "$b.cerr")"; fi
    done
  done
  # H21 子进程：用不带 -Werror 的默认生产构建（避免 H21-W 的警告连带掩盖失败关闭核查）
  b="$TMP/${cc}_prod_h21"
  if ! "$cc" -std=c11 -Wall -Wextra -I"$RT" "$HERE/h_abort.c" "${ALL[@]}" -o "$b" 2>/dev/null || [[ ! -x "$b" ]]; then
    bad "$cc/H21 生产构建失败"; continue; fi
  for m in align arith unknown freenull cleanup_mismatch stack_restore arena_exit_twice_entry handle_unlock_underflow stale_safe_prod; do
    out="$("$b" "$m" 2>&1)"; rc=$?
    if [[ $rc -ne 0 && $rc -ne 127 ]] && ! grep -q REACHED_END <<<"$out" && ! grep -qE '0x[0-9a-fA-F]{6,}' <<<"$out"; then ok "$cc/H21 $m：rc=$rc 失败关闭、无裸地址"
    else bad "$cc/H21 $m：rc=$rc out=$(head -2 <<<"$out")"; fi
  done
done
echo "留出探针合计：$pass 通过 / $fail 失败"
[[ $fail -eq 0 ]]
