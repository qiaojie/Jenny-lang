#!/usr/bin/env bash
# 复现：验收分支上经真实 CLI 入口跑 pre-commit 钩子，ESM 循环导入 + 顶层 await 死锁，退出码 13，所有提交被拒。
# 用法：bash repro_hook_tla.sh <仓库路径> <待验提交>
set -euo pipefail
REPO="$1"; SHA="$2"
TMP=$(mktemp -d)
git clone -q --no-checkout "$REPO" "$TMP/c"
cd "$TMP/c"
git fetch -q "$REPO" "$SHA"
git checkout -q -b orch/T-20261126-demo-x "$SHA"
git checkout -q -b orch/T-20261126-demo-x-acc
ln -s "$REPO/compiler/node_modules" compiler/node_modules
mkdir -p docs/tests/zz && echo hi > docs/tests/zz/r.md && git add docs/tests/zz/r.md
echo "== CLI 入口（钩子壳脚本就是这么调的）=="
node tools/preflight.ts --hook pre-commit; echo "exit=$?"     # 期望 0，实测 13 + “unsettled top-level await”
echo "== 以 import 方式调用（单测的方式）=="
cat > "$TMP/entry.mjs" <<EOF
const m = await import(process.argv[2] + '/tools/preflight.ts');
process.exitCode = await m.hookPreCommit(process.argv[2]);
EOF
node "$TMP/entry.mjs" "$PWD"; echo "exit=$?"                   # 0
rm -rf "$TMP"
