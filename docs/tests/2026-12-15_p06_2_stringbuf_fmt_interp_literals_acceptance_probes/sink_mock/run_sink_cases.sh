#!/usr/bin/env bash
# 复核轮 @std_fmt_sink 模拟 std 包留出用例（K1–K10）。仓库根执行：bash docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/sink_mock/run_sink_cases.sh
# 做法：在 /tmp 建镜像目录，软链 compiler/src、library 等，复制本仓 compiler/tests/c99/p06_2_fmt_interp_tests.ts（复用其 buildMockStdFmtPackage），关掉其自跑入口后追加本目录 sink_cases.tsfrag
set -eu
R="$(cd "$(dirname "$0")/../../../.." && pwd)"
T="$(mktemp -d /tmp/p062_sink_XXXX)"
mkdir -p "$T/compiler/tests/c99"
for x in src runtime node_modules; do ln -s "$R/compiler/$x" "$T/compiler/$x"; done
for x in library runtime docs; do ln -s "$R/$x" "$T/$x"; done
sed 's/^if (isMain) {$/if (false \&\& isMain) {/' "$R/compiler/tests/c99/p06_2_fmt_interp_tests.ts" > "$T/compiler/tests/c99/acc_sink.ts"
cat "$(dirname "$0")/sink_cases.tsfrag" >> "$T/compiler/tests/c99/acc_sink.ts"
(cd "$T/compiler" && node tests/c99/acc_sink.ts) | grep -E '^K[0-9]+'
rm -rf "$T"
