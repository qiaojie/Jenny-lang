#!/usr/bin/env bash
# 用法：bash run.sh <仓库或导出副本根目录>（默认取本脚本所在仓库）
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="${1:-$(cd "$HERE/../../.." && pwd)}"
J="node $ROOT/compiler/src/jenny.ts"
echo "== H01 本地 / 方法 / 泛型（D321，期望 :12 pass、:13 fail）"; $J run "$HERE/h01_local/h01.jni" | tail -3
echo "== H02 模块限定 / 成员导入 / 别名 / 同名异类型（D322+D323，期望 17 项中 :13 :16 :18 :21 :23 :25 :27 fail，其余 pass）"; $J run "$HERE/h02_pkg/src/main.jni" | tail -18
echo "== H03 字典消费方 clone / SlotBuf / 泛型函数（D322，期望 2 项 pass）"; $J run "$HERE/h03_dict_consumers/h03.jni" | tail -3
echo "== H06 守卫已释放、arena 仍存活时 eq 必须报 UAF（D321 FC-2）"; node "$HERE/h06_guard_live.ts"
echo "== H07 D324：.jni 入口不检 .jn 函数体（期望 check mv.jn 报 E0201；check mv.jni 应同样报错，现零诊断）"
$J check "$HERE/h07_jni_entry/mv.jn" | tail -1; $J check "$HERE/h07_jni_entry/mv.jni" | tail -1; $J run "$HERE/h07_jni_entry/mv.jni" | tail -2
