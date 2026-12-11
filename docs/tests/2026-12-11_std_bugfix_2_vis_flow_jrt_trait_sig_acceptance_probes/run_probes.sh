#!/usr/bin/env bash
# 用法：bash run_probes.sh <仓库根目录（含 compiler/）>
# 逐条打印 check 诊断码 / 双后端运行结果；在待验树与 merge-base 基线树各跑一遍对照。
set -u
ROOT=${1:?需要仓库根目录}; J="node $ROOT/compiler/src/jenny.ts"; D=$(cd "$(dirname "$0")" && pwd)
codes() { $J check "$1" 2>&1 | grep -o "E0[0-9]*_[A-Z_]*\|零诊断通过" | sort | uniq -c | tr '\n' ' '; }
for f in "$D"/d458/h01_member_ops/*.jn "$D"/d458/h0*/case.jn "$D"/d460/*.jn "$D"/d460/*.jni "$D"/d453/*.jn "$D"/e0507/*.jn; do
  echo "CHECK ${f#$D/} | $(codes "$f")"
done
runfn() { # $1 文件 $2 函数
  local a c
  a=$($J run "$1" --fn "$2" 2>&1 | grep -o "✓ [a-z_]*：pass\|CONTRACT_VIOLATION: [a-z]*\|unrunnable.*\|\[E0[0-9]*" | head -1)
  c=$($J run --backend=c99 "$1" --fn "$2" 2>&1 | grep -o '"kind":"[a-z]*"\|^-\?[0-9]*$\|失败.*' | head -1)
  echo "RUN ${1#$D/}::$2 | jrt: $a | c99: $c"
}
for fn in swp_req_bad swp_ok swp_ens_bad conv_req_bad conv_ens_bad conv_ok mk_bad mk_gen_bad weak_ok weak_req_bad weak_ens_bad dyn_ens_bad dyn_req_bad dflt_bad; do runfn "$D/d464/single.jn" $fn; done
for fn in b_ok a_req_bad a_ok b_ens_bad; do runfn "$D/d464x/case.jn" $fn; done
for fn in ok req_bad ens_bad; do runfn "$D/d464p/case.jn" $fn; done
for fn in main verify; do runfn "$D/d463/case.jn" $fn; done
echo "TEST d460/test_block_fwd.jni | jrt: $($J test "$D/d460/test_block_fwd.jni" 2>&1 | tail -1) | c99: $($J test --backend=c99 "$D/d460/test_block_fwd.jni" 2>&1 | tail -1)"
find "$D" -name .jenny-cache -type d -prune -exec rm -rf {} +
