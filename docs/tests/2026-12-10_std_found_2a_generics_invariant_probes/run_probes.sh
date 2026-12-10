#!/usr/bin/env bash
# 用法：bash run_probes.sh [<compiler 根目录>]（默认本仓 compiler/）；在导出副本里跑，C99 需要本机 clang。
# 每行输出：函数 | check=<错误数> | jrt=<结果>:<返回值> | c99=<退出码>:<输出>
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="${1:-$HERE/../../../compiler}"
J="$ROOT/src/jenny.ts"
d() { echo "## $1 $2"; node "$HERE/dual.ts" "$ROOT" "$HERE/$1" "$2" "${@:3}"; }
d h01_d415_local_shadow.jn main_check
d pkg2_d415_std_mem_paths/demo2.jn m1,m2
d h02_d415_std_mem_single.jn m1,m2
d pkg1_five_dims/demo.jn d415,d417,d414,d442_441_440,d418_ok,d418_ctor_bad,d418_method_bad
d h417_d417_alias_heads.jn main_check
d h417n_d417_negatives.jn bad1 --no-c99
d h421_d421_d414_scalar_proj.jn main_check,sz_i8
d h421e_d421_val_annot.jn conc,g1,g2
d h44x_d440_d441_d442.jn p1,p2,p3,p4,p5
d h44x_d440_d441_d442.jn p3,p4 --bits=32
d htp_d421_builtin_name_typaram.jn main_check --no-c99
d pkg7_d418_exits/demo7.jn q_ok,q_err,early_ok,nested_bad,block_bad2
d pkg7_d418_exits/demo7.jn q_err,nested_bad --release
d pkg5_d418_c99_private_method_regression/demo5.jn main_check
echo "## pkg6 D416 entry-only（jrt / C99 / 非入口模块）"
(cd "$HERE/pkg6_d416_entry_only" && for be in js c99; do node "$J" test demo6.jni --backend=$be 2>&1 | tail -1; node "$J" test sub/mod.jni --backend=$be 2>&1 | tail -1; done; rm -rf .jenny-cache sub/.jenny-cache)
echo "## 基线既有、范围外（D443～D446）"
d x_d443_pkg_contract_bare_name/demo3.jn m1,m3
d x_d444_vec_concrete_proj_typearg.jn conc
d x_d445_c99_vec_assoc_push.jn g_user,g_prim
d x_d446_solo/orphan.jn main_check --no-c99
d x_d446_solo/noimport.jn main_check --no-c99
