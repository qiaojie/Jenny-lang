#!/usr/bin/env bash
# B2b 验收留出探针（claude-acceptance，2026-11-28）复跑脚本。
# 用法：bash run.sh <compiler 目录>   例：bash run.sh /tmp/jenny_accept_xxx/compiler
# 每格打印“符合 / 不符”；期望值一律写“正确行为”（合法程序 pass、--unchecked 反例 illtyped）。
# 末行汇总不符数，不符 > 0 时退出码 1。只读运行，不改任何文件。
set -u
C=${1:?需要 compiler 目录}
H=$(cd "$(dirname "$0")" && pwd)
bad=0; n=0
run_fn() { # $1 文件 $2 函数 $3 期望（pass / illtyped） [$4 额外参数]
  n=$((n+1))
  local out; out=$(cd "$C" && node src/jenny.ts run "$1" --fn "$2" ${4:-} 2>&1 | grep -E '^[✓✗]' | head -1)
  if [[ "$3" == pass && "$out" == ✓* ]] || [[ "$3" == illtyped && "$out" == *illtyped* ]]; then echo "符合 ${1#$H/}:$2 → $3"; else echo "不符 ${1#$H/}:$2 期望 $3，实得 ${out:-<无>}"; bad=$((bad+1)); fi
}
fns() { grep -oE 'pub fn [a-z0-9_]+' "$1" | cut -d' ' -f3; }
# 维度 1 本地直接声明 · 正例（精确值 assert）
for f in $(fns "$H/h01_local_pos.jn"); do run_fn "$H/h01_local_pos.jn" "$f" pass; done
# 别名 / 泛型别名 / 泛型结构体 / 深层含参字段 · 正例（合法程序不得假报）
for F in h02_alias_edge h03_generic_alias_scalar h04_generic_alias_more h05_generic_struct h06_deep_generic_reassign h07_tuple_dict_typed; do
  for f in $(fns "$H/$F.jn"); do run_fn "$H/$F.jn" "$f" pass; done
done
# 维度 2/3/4 成员导入、模块限定、同名异源 · 正例
for f in member qualified qualified_generic_alias same_name; do run_fn "$H/mod/case.jn" "$f" pass; done
# 维度 2/3/4 · --unchecked 反例（运行期独立兜底）
for f in $(fns "$H/mod/neg.jn"); do run_fn "$H/mod/neg.jn" "$f" illtyped --unchecked; done
# 维度 5 .jni / .jn 配对（蓝图 jenny_test 精确值 7 条）
n=$((n+1)); out=$(cd "$C" && node src/jenny.ts run "$H/pair/case.jn" 2>&1 | tail -1)
if [[ "$out" == *"7 项，通过 7"* ]]; then echo "符合 pair → 7/7"; else echo "不符 pair：$out"; bad=$((bad+1)); fi
# 维度 1 · --unchecked 反例：槽位 / 字段 / 元组 / 数组 / 载荷 / 返回 / 闭包 / 泛型 / 容器 / char / 跨符号 / 可失败 / 可空 / mut 形参 / swap / trait 默认 Self / heap / for 项
for f in "$H"/unchk/*.jn; do run_fn "$f" main illtyped --unchecked; done
# 复核轮（2026-11-28）新增：返工新路径（元组 / 可空字典标签、无标签剥离、别名嵌套）正例 9 格 + --unchecked 反例 10 格
for f in $(fns "$H/r01_rework_pos.jn"); do run_fn "$H/r01_rework_pos.jn" "$f" pass; done
for f in "$H"/unchk_rework/*.jn; do run_fn "$f" main illtyped --unchecked; done
echo "合计 $n 格，不符 $bad"
# 附：x_e0313_generic_field.jn 为范围外基线既有检查器误拒（台账 D313），不计入上面合计
[[ $bad -eq 0 ]]
