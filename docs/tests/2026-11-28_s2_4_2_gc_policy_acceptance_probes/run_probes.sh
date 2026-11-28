#!/usr/bin/env bash
# S2.4-2 gc_policy 验收留出探针一键脚本（claude-acceptance，2026-11-28）
# 用法：bash run_probes.sh [jenny.ts 路径]（缺省用本仓 compiler/src/jenny.ts）
# 每行输出：探针  期望  实得（诊断码计数 + 退出码）  结论
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
J="${1:-$HERE/../../../compiler/src/jenny.ts}"
codes(){ node "$J" check "$@" 2>&1 | grep -oE '\[[EW][0-9]{4}' | tr -d '[' | sort | uniq -c | awk '{printf "%s×%s ", $2, $1}'; echo "exit=${PIPESTATUS[0]}"; }
spans(){ node "$J" check "$@" 2>&1 | grep -E '^ *--> ' | sed -E 's/^ *--> //' | sed -E "s#^$HERE/##" | tr '\n' ' '; }
chk(){ local name="$1" want="$2" got="$3"; if [[ "$got" == "$want" ]]; then r=PASS; else r=FAIL; fi; printf '%-26s want[%s] got[%s] %s\n' "$name" "$want" "$got" "$r"; }
cd "$HERE"
chk H01 "W0308×1 exit=0" "$(codes h01_generic_fn_only/case.jn)"
chk H01b "exit=0" "$(codes h01b_generic_uncalled/case.jn)"
chk H02 "W0308×1 exit=0" "$(codes h02_alias_crossdomain/case.jn)"
chk H03 "W0308×1 exit=0" "$(codes h03_qualified_enum/case.jn)"
chk H04a "exit=0" "$(codes h04a_samename_xpkg/case.jn)"
chk H04b "exit=0" "$(codes h04b_samename_xpkg/case.jn)"
chk H05-root "h05_entry_indep/lib/mod.jni:3:20 " "$(spans h05_entry_indep/case.jn)"
chk H05-jn "h05_entry_indep/lib/mod.jni:3:20 " "$(spans h05_entry_indep/lib/mod.jn)"
chk H05-jni "h05_entry_indep/lib/mod.jni:3:20 " "$(spans h05_entry_indep/lib/mod.jni)"
chk H05-both "h05_entry_indep/lib/mod.jni:3:20 " "$(spans h05_entry_indep/lib/mod.jn h05_entry_indep/lib/mod.jni)"
chk H06-jn "h06_forbid_paired_jni/m.jn:4:13 h06_forbid_paired_jni/m.jni:4:13 " "$(spans h06_forbid_paired_jni/m.jn)"
chk H06-jni "h06_forbid_paired_jni/m.jni:4:13 " "$(spans h06_forbid_paired_jni/m.jni)"
chk E01 "exit=0" "$(codes e01_toml_comment/case.jn)"
chk E01-cli "exit=0" "$(codes e01_toml_comment/case.jn --allow-gc-self-cycles)"
chk E02-none "exit=0" "$(codes e02_cli_override/case.jn)"
chk E02-forbid "E0520×1 exit=1" "$(codes e02_cli_override/case.jn --gc-policy=forbid)"
chk E02-rc-space "W0308×1 exit=0" "$(codes e02_cli_override/case.jn --gc-policy rc_only)"
chk E02-rc-first "W0308×1 exit=0" "$(codes --gc-policy rc_only e02_cli_override/case.jn)"
chk E03-none "exit=0" "$(codes e03_manifestless/case.jn)"
chk E03-forbid "E0520×2 exit=1" "$(codes e03_manifestless/case.jn --gc-policy=forbid)"
chk E03-tracing "exit=1" "$(codes e03_manifestless/case.jn --gc-policy=tracing)"
chk E03-missing "exit=1" "$(codes e03_manifestless/case.jn --gc-policy)"
chk E04 "E0520×6 E0704×1 exit=1" "$(codes e04_forbid_positions/case.jn)"
chk E05-forbid "E0520×1 exit=1" "$(codes e05_forbid_crossdomain/case.jn)"
chk E05-cyclic "W0308×1 exit=0" "$(codes e05_forbid_crossdomain/case.jn --gc-policy=cyclic)"
# —— 复核轮新增（2026-11-28，返工复核）：多段 .jni 坐标归属 ——
chk R01-jn "r01_multiseg_forbid/m.jn:4:13 r01_multiseg_forbid/m.jni:11:13 r01_multiseg_forbid/m.jni:16:10 " "$(spans r01_multiseg_forbid/m.jn)"
chk R01-jni "r01_multiseg_forbid/m.jni:11:13 r01_multiseg_forbid/m.jni:16:10 " "$(spans r01_multiseg_forbid/m.jni)"
chk R01-both "r01_multiseg_forbid/m.jn:4:13 r01_multiseg_forbid/m.jni:11:13 r01_multiseg_forbid/m.jni:16:10 " "$(spans r01_multiseg_forbid/m.jn r01_multiseg_forbid/m.jni)"
chk R02-jn "r02_multiseg_nongc/m.jni:16:16 " "$(spans r02_multiseg_nongc/m.jn)"
chk R02-jni "r02_multiseg_nongc/m.jni:16:16 " "$(spans r02_multiseg_nongc/m.jni)"
chk R02-both "r02_multiseg_nongc/m.jni:16:16 " "$(spans r02_multiseg_nongc/m.jn r02_multiseg_nongc/m.jni)"
