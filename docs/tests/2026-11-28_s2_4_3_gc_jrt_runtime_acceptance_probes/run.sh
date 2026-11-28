#!/usr/bin/env bash
# S2.4-3 独立验收五维留出探针（claude-acceptance，2026-11-28）复跑脚本。
# 用法：bash run.sh <compiler 目录>   例：bash run.sh /tmp/jenny_accept_xxx/compiler
# 期望值一律写“本单交付后的正确行为”：pass / violation:UAF / fail:残余（T17 窗口）。
# D319 两格是范围外基线既有缺陷（同名异源下模块限定下转型不命中），单列 known，不计入不符。
set -u
C=${1:?需要 compiler 目录}
H=$(cd "$(dirname "$0")" && pwd)
bad=0; n=0; known=0
one() { # $1 文件 $2 函数 $3 期望（pass / violation:UAF / fail:残余 / known:D319）
  n=$((n+1))
  local out; out=$(cd "$C" && node src/jenny.ts run "$1" --fn "$2" 2>&1 | grep -E '^[✓✗]' | head -1)
  local ok=0
  case "$3" in
    pass) [[ "$out" == ✓* ]] && ok=1 ;;
    violation:UAF) [[ "$out" == *violation*UAF* ]] && ok=1 ;;
    fail:残余) [[ "$out" == *fail*残余*S2.7* ]] && ok=1 ;;
    known:D319) [[ "$out" == *fail*assert* ]] && { known=$((known+1)); echo "已知 ${1#$H/}:$2 → D319（基线既有）"; return; } ;;
  esac
  if [[ $ok -eq 1 ]]; then echo "符合 ${1#$H/}:$2 → $3"; else echo "不符 ${1#$H/}:$2 期望 $3，实得 ${out:-<无>}"; bad=$((bad+1)); fi
}
fns() { grep -oE "pub fn $2[a-z0-9_]*" "$1" | cut -d' ' -f3; }
# 维度 1 本作用域直接声明（H01，14 格）与对抗（H06，7 格）
for f in $(fns "$H/h01_local.jn" h01_); do one "$H/h01_local.jn" "$f" pass; done
for f in $(fns "$H/h06_adv.jn" h06_); do one "$H/h06_adv.jn" "$f" pass; done
# 维度 2 成员导入与别名 / 维度 3 模块限定
one "$H/mod/case.jn" h02_member_import pass
one "$H/mod/case.jn" h03_qualified pass
# 维度 4 同名异源与局部遮蔽
one "$H/mod_same/case.jn" h04_same_name pass
one "$H/mod_same/case.jn" h04b_same_name_downcast known:D319
one "$H/mod_same/case.jn" h04b_same_name_downcast_heap known:D319
# 维度 5 .jni / .jn 配对（蓝图 jenny_test 6 条精确值）
n=$((n+1)); out=$(cd "$C" && node src/jenny.ts run "$H/pair/case.jn" 2>&1 | tail -1)
if [[ "$out" == *"6 项，通过 6"* ]]; then echo "符合 pair → 6/6"; else echo "不符 pair：$out"; bad=$((bad+1)); fi
# 过渡窗口 T16 / T17（H07）
one "$H/h07_window.jn" h07_t16_gc_target_uaf violation:UAF
one "$H/h07_window.jn" h07_t17_three_cycle fail:残余
one "$H/h07_window.jn" h07_t17_cycle_broken pass
one "$H/h07_window.jn" h07_t17_self_cycle fail:残余
# X1 判别程序（--unchecked，FC-10 的可观测效果）
n=$((n+1)); out=$(cd "$C" && node src/jenny.ts run "$H/x1_fc10_unchecked.jn" --fn main --unchecked 2>&1 | grep -E "^[✓✗]" | head -1)
if [[ "$out" == ✓* ]]; then echo "符合 x1_fc10_unchecked.jn:main → pass（--unchecked）"; else echo "不符 x1_fc10_unchecked.jn:main：$out"; bad=$((bad+1)); fi
echo "合计 $n 格，不符 $bad，已知（D319）$known"
[[ $bad -eq 0 ]]
