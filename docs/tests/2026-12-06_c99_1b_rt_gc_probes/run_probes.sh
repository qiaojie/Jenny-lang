#!/usr/bin/env bash
# C99-1b 留出探针驱动（claude-acceptance）。用法：bash run_probes.sh <仓库根> [cc]
# 每格单独进程运行（小栈 ulimit -s 256），输出 “格 模式 结果”。
set -u
ROOT="${1:?repo root}"
CC="${2:-clang}"
HERE="$(cd "$(dirname "$0")" && pwd)"
RT="$ROOT/runtime/c99"
TMP="$(mktemp -d /tmp/c99_1b_probe_XXXXXX)"
trap 'rm -rf "$TMP"' EXIT
SRCS="$RT/rt_core.c $RT/rt_stack.c $RT/rt_arena.c $RT/rt_handle.c $RT/rt_gc.c $RT/rt_golden.c"
COMMON="-std=c11 -O1 -g -Wall -Wextra -I$RT -I$RT/tests -DJENNY_RT_AUDIT_ALLOC=1 -DJENNY_RT_TEST_FATAL_TRAP=1"

build() { # mode extra tag
  # shellcheck disable=SC2086
  $CC $COMMON -DJENNY_RT_GC_MODE="$1" $2 $SRCS "$HERE/h_gc_holdout.c" -o "$TMP/$3" 2>"$TMP/$3.cc.log" || { echo "BUILD_FAIL $3"; cat "$TMP/$3.cc.log"; return 1; }
}

run_cell() { # bin cell
  local out
  out=$( (ulimit -s 256; "$TMP/$1" "$2") 2>&1 ); local rc=$?
  if [ $rc -eq 0 ] && ! grep -q 'FAIL\|runtime error' <<<"$out"; then
    echo "$2 [$1] PASS"
  else
    echo "$2 [$1] RED rc=$rc :: $(grep -m3 'FAIL\|error\|FAULT\|Segmentation' <<<"$out" | tr '\n' ' ')"
  fi
}

build 1 "" m1 && for c in H01 H06; do run_cell m1 $c; done
build 2 "" m2 && for c in H01 H03 H04b H06 H07 H10; do run_cell m2 $c; done
build 3 "-DJENNY_RT_AUDIT_GC=1" m3 && for c in H01 H02 H04a H05a H05b H06 H07 H10; do run_cell m3 $c; done
# ASan+UBSan 档（不限栈：ASan 自身栈开销大）
build 3 "-fsanitize=address,undefined -fno-sanitize-recover=all -DJENNY_RT_AUDIT_GC=1" m3asan && for c in H05a H05b H06 H07; do
  out=$("$TMP/m3asan" $c 2>&1); rc=$?; [ $rc -eq 0 ] && echo "$c [m3asan] PASS" || echo "$c [m3asan] RED rc=$rc $(head -3 <<<"$out" | tr '\n' ' ')"; done
build 2 "-fsanitize=address,undefined -fno-sanitize-recover=all" m2asan && for c in H07; do
  out=$("$TMP/m2asan" $c 2>&1); rc=$?; [ $rc -eq 0 ] && echo "$c [m2asan] PASS" || echo "$c [m2asan] RED rc=$rc $(head -3 <<<"$out" | tr '\n' ' ')"; done

# H08 黄金流转义
build 3 "-DJENNY_RT_GOLDEN_STREAM=1" m3g && "$TMP/m3g" --emit-golden >"$TMP/h08.ndjson" 2>"$TMP/h08.err"; echo "H08 emit rc=$?"
node "$HERE/verify_golden.ts" "$ROOT" "$TMP/h08.ndjson"

# H09 符号裁剪（目标文件全部符号含 static，nm 不加 -g）
for m in 0 1 2 3; do
  $CC -std=c11 -O0 -c -I"$RT" -DJENNY_RT_GC_MODE=$m $([ $m = 3 ] && echo -DJENNY_RT_AUDIT_GC=1) "$RT/rt_gc.c" -o "$TMP/rt_gc_m$m.o"
  nm "$TMP/rt_gc_m$m.o" | awk '{print $NF}' | sort > "$TMP/syms_m$m.txt"
done
echo "H09 m0 符号数=$(wc -l <"$TMP/syms_m0.txt") 内容：$(tr '\n' ' ' <"$TMP/syms_m0.txt")"
echo "H09 m1 追踪/影子/复合根/Tarjan/清扫/调试链残留：$(grep -Ei 'tarjan|sweep|mark|shadow|comp_|collect|debug_live|audit|white|tj_' "$TMP/syms_m1.txt" | tr '\n' ' ')<END>"
echo "H09 m2 影子/复合根/收集/审计残留：$(grep -Ei 'shadow|comp_link|comp_unlink|collect_cycles|audit|mark_push_custom' "$TMP/syms_m2.txt" | tr '\n' ' ')<END>"
echo "H09 m3 Tarjan 残留：$(grep -Ei 'tarjan|tj_' "$TMP/syms_m3.txt" | tr '\n' ' ')<END>"
$CC -std=c11 -O0 -c -I"$RT" -DJENNY_RT_GOLDEN_STREAM=0 "$RT/rt_golden.c" -o "$TMP/rt_golden_off.o"
echo "H09 golden=0 符号：$(nm "$TMP/rt_golden_off.o" | awk '{print $NF}' | tr '\n' ' ')<END>"
